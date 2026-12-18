'use client';

import { useEffect, useMemo, useState } from 'react';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import {
  buildImageFilter,
  canvasImagesOf,
  choiceSidesOf,
  detailWidthOf,
  imageChoiceOf,
  isEquirectangularCanvas,
  normalizeRotation,
  physdimOf,
  rawCanvasOf,
  resolvePanoramaMode,
  type CanvasImages,
  type CanvasPainting,
  type ImageAnnotation,
  isLayerVisible,
  isVideoLayer,
  layerPaintingsOf,
  labelIn,
  layerItemsOf,
  layerOpacity,
  nextPlaybackStep,
  playbackStepCount,
  orderLayers,
  playbackSettings,
  type PaintingContent,
  type Physdim,
  youTubeIdOf,
} from '../../core';
import {
  canvasLayersAtom,
  choiceCompareAtom,
  layerOrderAtom,
  layerPlaybackAtom,
  layerPlaybackOptionsAtom,
  layerSettingsAtom,
} from '../atoms';
import { imageAdjustmentsAtom, imageTransformAtom, panoramaOverrideAtom } from '../internalState';
import { useContentLocale, useTranslations } from '../env';
import { usePlayback } from '../playback';
import ChoiceBar, { compareBIndex, type ChoiceCompareControls } from './ChoiceBar';
import ImageCompareView from './ImageCompareView';
import AuthPrompt from '../auth/AuthPrompt';
import { useAuthPanels } from '../auth/authStore';
import { AnnotationBoxes, MediaCover } from './ImageExtras';
import ImageLayerView, { type LayerWait } from './ImageTiles';
import VideoLayerView from './VideoLayerView';
import { LoadingChip, LoadingOverlay } from '../layout/Loading';
import ImageView from './ImageView';
import Panorama360View from './Panorama360View';
import PhysicalRuler from './PhysicalRuler';
import { useRawManifest } from './rawManifest';
import { useVideoPoster } from './videoPoster';
import Waveform from './Waveform';
import { DISPLAYS } from './registry';
import type { Display, DisplayProps } from './types';

// Shows a whole Canvas read from the source manifest as served.
// It handles deep zoom through the Image API, rotation, compositing, Choice, annotations with images,
// placeholderCanvas, accompanyingCanvas, thumbnails, and Canvases without an image.
// Audio shows the picture of accompanyingCanvas (else placeholderCanvas), or a waveform without either (Waveform.tsx).
//
// Why the source manifest: the conversion on load (convertToV4) and ContainerInfo drop the Canvas size,
// the Image API service, SpecificResource (rotation, region) and the annotations' positions. The served JSON
// is kept with the shown manifest (shownManifestAtom); without it, the display goes on with the converted one.


const hasKind = (p: CanvasPainting, ...kinds: string[]) => p.options.some((o) => kinds.includes(o.kind));

const nextDisplay = (props: DisplayProps): Display | undefined => {
  const i = DISPLAYS.findIndex((d) => d.id === imageCanvasDisplay.id);
  return DISPLAYS.slice(i + 1).find((d) => d.match(props.container));
};

// ---- an image Canvas

function ImageBody({
  props,
  images,
  paintings,
  physdim,
  autoPanorama,
}: {
  props: DisplayProps;
  images: CanvasImages;
  paintings: CanvasPainting[];
  physdim?: Physdim;
  autoPanorama: boolean;
}) {
  const t = useTranslations('Viewer');
  const locale = useContentLocale();
  const { container } = props;
  const [failedBase, setFailedBase] = useState(false);
  // what the bottom image still waits for (told by its layer; the ring is shown until then), and its tiles still coming
  const [baseWait, setBaseWait] = useState<LayerWait>('hidden');
  const [pendingTiles, setPendingTiles] = useState(0);
  // while access is being checked or the login is offered, no image is expected, so no "could not load"
  const authPanels = useAuthPanels();
  const authPending = authPanels.some(({ state }) => state.phase !== 'ok');
  // the login panel is on screen (not while access is only being checked)
  const loginShown = authPanels.some(({ state }) => state.phase !== 'ok' && state.phase !== 'probing');
  const settings = useAtomValue(layerSettingsAtom);
  const setSettings = useSetAtom(layerSettingsAtom);
  const order = useAtomValue(layerOrderAtom)[container.id];
  const setCanvasLayers = useSetAtom(canvasLayersAtom);
  const imageAdjustments = useAtomValue(imageAdjustmentsAtom);
  const imageTransform = useAtomValue(imageTransformAtom);
  const [panoramaOverrides, setPanoramaOverrides] = useAtom(panoramaOverrideAtom);
  const panoramaActive = resolvePanoramaMode(autoPanorama, panoramaOverrides[container.id]);
  const imageFilter = useMemo(() => buildImageFilter(imageAdjustments), [imageAdjustments]);
  const userRotation = normalizeRotation(imageTransform.rotation);
  const userMirror = imageTransform.mirror;

  // every image (each option of a Choice too) is a layer; the Layers tab changes how they are drawn
  const items = useMemo(() => layerItemsOf(paintings, { videos: true }), [paintings]);
  useEffect(() => {
    setCanvasLayers({ canvasId: container.id, items });
  }, [container.id, items, setCanvasLayers]);

  // layer playback (started in the Layers tab of the right panel). It goes on here even when the tab is closed
  const [playback, setPlayback] = useAtom(layerPlaybackAtom);
  const { seconds, loop } = useAtomValue(layerPlaybackOptionsAtom);
  const playing = playback && playback.canvasId === container.id ? playback : null;
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      const count = playbackStepCount(playing.groups);
      const step = nextPlaybackStep(playing.step, count, loop);
      if (step === null) {
        setPlayback(null);
        return;
      }
      setSettings((s) => playbackSettings(s, playing.ids, playing.groups, step, playing.direction));
      // without repeat, stop at the last step
      setPlayback(!loop && step === count - 1 ? null : { ...playing, step });
    }, seconds * 1000);
    return () => clearTimeout(timer);
  }, [playing, seconds, loop, setSettings, setPlayback]);
  // stop when moving to another Canvas
  useEffect(
    () => () => setPlayback((p) => (p && p.canvasId === container.id ? null : p)),
    [container.id, setPlayback],
  );

  const drawn = orderLayers(items, order).filter((it) => isLayerVisible(it, settings));
  const annotations: ImageAnnotation[] = [...drawn.flatMap((it) => it.layer.annotations), ...images.annotations];

  // a Choice also gets the quick switch above the image: showing one option hides the others
  const choiceIndex = (p: CanvasPainting) =>
    Math.max(
      0,
      items.filter((it) => it.paintingId === p.id).findIndex((it) => isLayerVisible(it, settings)),
    );
  const choose = (p: CanvasPainting, index: number) =>
    setSettings((s) => {
      const next = { ...s };
      for (const it of items.filter((x) => x.paintingId === p.id)) {
        next[it.id] = { ...next[it.id], visible: it.optionIndex === index };
      }
      return next;
    });
  const bars = paintings
    .filter((p) => p.options.length > 1)
    .map((p) => ({
      painting: p,
      content: {
        id: p.id,
        label: p.label,
        options: p.options.map((o) => ({ url: o.url, kind: 'Image' as const, label: o.label })),
      } satisfies PaintingContent,
    }));

  const { width, height } = images;
  // the same for every visibility and order, so switching layers keeps the zoom
  const key = items.map((it) => it.layer.url).join('|');
  // the base is the first image (a video may come first in the manifest)
  const base = items.find((it) => !isVideoLayer(it.layer))?.id;
  const baseLayer = drawn.find((it) => it.id === base)?.layer;
  const compared = imageChoiceOf(images);

  // in-place comparison (chosen in the Choice bar): A is the shown candidate, B another one (by default the next)
  const [cmp, setCmp] = useAtom(choiceCompareAtom);
  const comparedBar = compared ? bars.find((b) => b.painting.id === compared.id) : undefined;
  const pickA = comparedBar ? choiceIndex(comparedBar.painting) : 0;
  const optionCount = comparedBar?.painting.options.length ?? 0;
  const storedB = compared ? cmp.b[compared.id] : undefined;
  const pickB = compareBIndex(storedB, pickA, optionCount);
  const compareControls: ChoiceCompareControls | undefined =
    compared && optionCount > 1
      ? {
          mode: cmp.mode,
          onModeChange: (mode) => setCmp((c) => ({ ...c, mode })),
          b: pickB,
          onBChange: (index) => setCmp((c) => ({ ...c, b: { ...c.b, [compared.id]: index } })),
          opacity: cmp.opacity,
          onOpacityChange: (opacity) => setCmp((c) => ({ ...c, opacity })),
        }
      : undefined;
  const sides = compareControls && cmp.mode !== 'single' && compared ? choiceSidesOf(images, compared, [pickA, pickB]) : undefined;
  const optionName = (i: number) => {
    const o = comparedBar?.painting.options[i];
    return o ? labelIn(o.label, locale) || decodeURIComponent(o.url.split('/').pop() ?? o.url) : '';
  };

  const primaryImage = drawn.find((it) => !isVideoLayer(it.layer));
  // only for an image that is drawn here (the comparison shows its own rings), has a size and is not behind a login
  const waitingBase = !!baseLayer && !sides && !!width && !!height && baseWait !== null && !loginShown;
  const showPanorama = panoramaActive && Boolean(primaryImage) && !(sides && cmp.mode !== 'single');

  return (
    <>
      {bars.map((b) => (
        <ChoiceBar
          key={b.content.id}
          painting={b.content}
          index={choiceIndex(b.painting)}
          onChange={(i) => choose(b.painting, i)}
          compare={b.content.id === compared?.id ? compareControls : undefined}
        >
          {/* the Choice the comparison page compares */}
          {b.content.id === compared?.id &&
            props.renderActions?.({
              iiifContent: props.iiifContent,
              shownUrl: props.shownUrl,
              hasChoices: true,
              selectedIndex: props.selectedIndex,
            })}
        </ChoiceBar>
      ))}
      <div className="relative flex-1 min-h-0 min-w-0 flex flex-col">
        {showPanorama && primaryImage ? (
          <Panorama360View
            key={primaryImage.layer.url}
            src={primaryImage.layer.url}
            imageFilter={imageFilter}
            onExit360={() => setPanoramaOverrides((prev) => ({ ...prev, [container.id]: false }))}
          />
        ) : sides && cmp.mode !== 'single' ? (
          <ImageCompareView
            sides={sides}
            mode={cmp.mode}
            labels={[optionName(pickA), optionName(pickB)]}
            opacity={cmp.opacity}
            swipeHandleLabel={t('choiceSwipeHandle')}
            spyglassHint={t('choiceSpyglassHint')}
            extra={<AnnotationBoxes annotations={annotations} canvasWidth={width!} canvasHeight={height!} />}
            container={container}
          />
        ) : width && height ? (
          <ImageView
            key={key}
            canvasWidth={width}
            canvasHeight={height}
            detailWidth={detailWidthOf(items.map((it) => it.layer))}
            container={container}
            rotation={userRotation}
            mirror={userMirror}
            imageFilter={imageFilter}
            extra={<AnnotationBoxes annotations={annotations} canvasWidth={width} canvasHeight={height} />}
            over={
              physdim
                ? (stage) => <PhysicalRuler physdim={physdim} canvasWidth={width} canvasHeight={height} stage={stage} />
                : undefined
            }
          >
            {(stage) =>
              drawn.map((it) => isVideoLayer(it.layer) ? (
                <VideoLayerView
                  key={it.id}
                  layer={it.layer}
                  canvasWidth={width}
                  canvasHeight={height}
                  stage={stage}
                  opacity={layerOpacity(it, settings)}
                />
              ) : (
                <ImageLayerView
                  key={it.id}
                  layer={it.layer}
                  canvasWidth={width}
                  canvasHeight={height}
                  stage={stage}
                  opacity={layerOpacity(it, settings)}
                  onFailed={it.id === base ? () => setFailedBase(true) : undefined}
                  // a failure before login is cleared when the image loads after login
                  onLoaded={it.id === base ? () => setFailedBase(false) : undefined}
                  onTilesPending={it.id === base ? setPendingTiles : undefined}
                  // the overlay below stands for the base image only
                  onWait={it.id === base ? setBaseWait : undefined}
                />
              ))
            }
          </ImageView>
        ) : (
          // neither the Canvas nor the image says how big it is: the plain image
          (() => {
            const first = drawn.find((it) => !isVideoLayer(it.layer));
            return (
              first && (
                <ImageView
                  key={first.layer.url}
                  src={first.layer.url}
                  container={container}
                  rotation={userRotation}
                  mirror={userMirror}
                  imageFilter={imageFilter}
                />
              )
            );
          })()
        )}
        <AuthPrompt />
        {!showPanorama && failedBase && !waitingBase && items.length === 1 && !authPending && <FailedHint />}
        {!showPanorama && waitingBase && <LoadingOverlay label={t('imageLoading')} />}
        {!showPanorama && !waitingBase && pendingTiles > 0 && <LoadingChip label={t('imageSharpening')} />}
      </div>
    </>
  );
}

function FailedHint() {
  const t = useTranslations('Viewer');
  return (
    <div className="absolute inset-0 grid place-items-center text-sm text-[var(--ds-fg)]" role="alert">
      {t('imageError')}
    </div>
  );
}

// ---- a Canvas that paints no image (missing, or only video / audio)

function Missing({ images }: { images: CanvasImages }) {
  const t = useTranslations('Viewer');
  const ratio = images.width && images.height ? images.width / images.height : 0.7;
  return (
    <div className="relative flex-1 min-h-0 min-w-0 grid place-items-center p-4">
      <div
        className="grid place-items-center border-2 border-dashed border-[var(--ds-border)] text-sm text-[var(--ds-fg)] text-center p-4 max-w-full max-h-full"
        style={{ aspectRatio: ratio, height: '80%' }}
        role="status"
      >
        {t('missingImage')}
      </div>
    </div>
  );
}

function CompanionPicture({ companion }: { companion: NonNullable<CanvasImages['accompanying']> }) {
  const w = companion.width ?? companion.layer.width;
  const h = companion.height ?? companion.layer.height;
  if (!w || !h) return <ImageView src={companion.layer.url} />;
  return (
    <ImageView canvasWidth={w} canvasHeight={h} detailWidth={companion.layer.width}>
      {(stage) => <ImageLayerView layer={companion.layer} canvasWidth={w} canvasHeight={h} stage={stage} />}
    </ImageView>
  );
}

function MediaBody({ props, images, kind }: { props: DisplayProps; images: CanvasImages; kind: 'Video' | 'Audio' }) {
  const next = nextDisplay(props);
  const { mediaRef, currentTime } = usePlayback();
  const [dismissedId, setDismissedId] = useState<string | null>(null);
  // a video without a cover gets one from a frame inside the video
  const own = kind === 'Video' ? images.placeholder?.layer.url ?? images.thumbnail : undefined;
  // the YouTube player shows its own cover and play button, so no cover over it
  const youTube = kind === 'Video' && images.paintings.some((p) => p.options.some((o) => o.kind === 'Video' && youTubeIdOf(o.url)));
  const video = kind === 'Video' && !youTube && !own && !images.accompanying
    ? images.paintings.flatMap((p) => p.options).find((o) => o.kind === 'Video')?.url
    : undefined;
  const still = useVideoPoster(video);
  if (!next) return null;
  const Next = next.Component;

  const companion = images.accompanying ?? (kind === 'Audio' ? images.placeholder : undefined);
  if (companion) {
    // the picture that goes with the sound (or video): above the player
    return (
      <div className="flex-1 min-h-0 min-w-0 flex flex-col">
        <div className={kind === 'Audio' ? 'relative flex-1 min-h-0' : 'relative flex-1 min-h-0 basis-1/2'}>
          <CompanionPicture companion={companion} />
        </div>
        <div className={kind === 'Audio' ? 'shrink-0 flex flex-col' : 'flex-1 min-h-0 flex flex-col basis-1/2'}>
          <Next {...props} />
        </div>
      </div>
    );
  }

  // a sound with no picture to go with it: Kasane's own choice (the specification says nothing) is its waveform
  const sound = kind === 'Audio' ? images.paintings.flatMap((p) => p.options).find((o) => o.kind === 'Audio') : undefined;
  if (sound) {
    return (
      <div className="relative flex-1 min-h-0 min-w-0 flex flex-col">
        <Waveform src={sound.url} player={<Next {...props} />} />
      </div>
    );
  }

  // a video shows its placeholder (or thumbnail, or a still taken from it) until it is played
  return (
    <div className="relative flex-1 min-h-0 min-w-0 flex flex-col">
      <Next {...props} />
      {kind === 'Video' && !youTube && (
        <MediaCover
          src={own ?? still}
          dismissed={dismissedId === props.container.id || currentTime > 0}
          onDismiss={() => setDismissedId(props.container.id)}
          onPlay={() => {
            mediaRef.current?.play()?.catch(() => {});
          }}
        />
      )}
    </div>
  );
}

// ---- the display

function ImageCanvasDisplay(props: DisplayProps) {
  const t = useTranslations('Viewer');
  const locale = useContentLocale();
  const raw = useRawManifest(props.shownUrl ?? props.iiifContent);
  const { container } = props;

  // before the source manifest arrives, a converted Canvas (a Scene) is not yet known to be flat
  const waiting = raw === undefined && container.kind === 'Scene';
  const source = useMemo(() => rawCanvasOf(raw ?? props.manifest, container.id), [raw, props.manifest, container.id]);
  const images = useMemo(() => canvasImagesOf(source, locale), [source, locale]);
  const physdim = useMemo(() => physdimOf(source), [source]);
  // the images, and the videos placed with them (recipe 0036 with a clip): all drawn as layers
  const imagePaintings = useMemo(() => layerPaintingsOf(images.paintings), [images]);
  const autoPanorama = useMemo(
    () => isEquirectangularCanvas(source, raw ?? props.manifest),
    [source, raw, props.manifest],
  );

  if (waiting) {
    return (
      <div className="relative flex-1 min-h-0 min-w-0">
        <LoadingOverlay label={t('imageLoading')} />
      </div>
    );
  }

  const delegate = () => {
    const next = nextDisplay(props);
    return next ? <next.Component {...props} /> : null;
  };

  // a real 3D Scene (without a model yet), or a type this display does not read
  if (!source || source.type === 'Scene') return delegate();

  const mediaPainting = images.paintings.find((p) => hasKind(p, 'Video', 'Audio'));

  let body: React.ReactNode;
  if (imagePaintings.length > 0) {
    body = (
      <ImageBody
        props={props}
        images={images}
        paintings={imagePaintings}
        physdim={physdim}
        autoPanorama={autoPanorama}
      />
    );
  } else if (mediaPainting) {
    const kind = mediaPainting.options.find((o) => o.kind === 'Video' || o.kind === 'Audio')!.kind as 'Video' | 'Audio';
    body = <MediaBody props={props} images={images} kind={kind} />;
  } else if (images.paintings.length === 0) {
    body = <Missing images={images} />;
  } else {
    return delegate();
  }

  // the list of pages is the Pages tab of the right panel (panels/PagesPanel.tsx)
  return <>{body}</>;
}

const hasModel = (c: DisplayProps['container']) => c.painting.some((p) => p.options.some((o) => o.kind === 'Model'));

export const imageCanvasDisplay: Display = {
  id: 'image-canvas',
  // Canvas / Timeline that paint something other than a model, and a Scene without a model
  // (a Canvas the converter turned into a Scene: a Choice, a rotated image, a missing image).
  match: (c) => !hasModel(c) && (c.kind === 'Scene' || c.painting.length > 0),
  Component: ImageCanvasDisplay,
};
