import Navbar from '@/components/landing/Navbar';
import Hero from '@/components/landing/Hero';
import { Creators, LanguageSelect } from '@/components/landing/Creators';
import Templates from '@/components/landing/Templates';
import Features from '@/components/landing/Features';
import Testimonials from '@/components/landing/Testimonials';
import Pricing from '@/components/landing/Pricing';
import { FAQ, Footer } from '@/components/landing/FAQ';
import { getLandingContent } from '@/lib/landingContent';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const { testimonials, creators, languages } = await getLandingContent();
  return (
    <>
      <Navbar reviews={testimonials.length > 0} />
      <main>
        <Hero />
        <Creators creators={creators} />
        <LanguageSelect languages={languages} />
        <Templates languages={languages} />
        <Features />
        <Testimonials testimonials={testimonials} />
        <Pricing />
        <FAQ />
      </main>
      <Footer />
    </>
  );
}
