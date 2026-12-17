import Header from '@/components/Header';
import Footer from '@/components/Footer';

export default function CommonLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col min-h-screen">
      <Header />
      {/* overflow-clip, not overflow-hidden: it clips the same way, but hidden makes <main> a scroll
          container, which stops sticky elements inside it (the page's table of contents) from sticking. */}
      <main className="flex-1 flex overflow-clip">
        <div className="w-full flex flex-col">
          <div className="flex-1">{children}</div>
          <div className="hidden sm:block">
            <Footer />
          </div>
        </div>
      </main>
      <div className="sm:hidden">
        <Footer />
      </div>
    </div>
  );
}
