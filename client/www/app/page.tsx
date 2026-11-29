import type { Metadata } from 'next';
import { MainNav } from '@/components/marketingUi';
import { Hero } from '@/components/new-landing/Hero';
import { Section } from '@/components/new-landing/Section';
import { BuiltForAI } from '@/components/new-landing/BuiltForAI';
import { BatteriesForAI } from '@/components/new-landing/BatteriesForAI';
import { SyncEngine } from '@/components/new-landing/SyncEngine';
import { SyncRelations } from '@/components/new-landing/SyncRelations';
import { Footer } from '@/components/new-landing/Footer';
export const metadata: Metadata = {
  title: 'SidekickDB',
  openGraph: {
    title: 'SidekickDB: the best backend for AI-coded apps',
    description:
      'We make you and your agent more productive by giving your frontend a real-time database.',
  },
};

export default function HomePage() {
  return (
    <div className="text-off-black w-full overflow-x-auto">
      <MainNav />
      <main className="flex-1">
        <section className="relative bg-linear-to-b from-[#FBF9F6] via-[#f2965040] to-white">
          <div className="relative z-10 pt-0 pb-8 sm:pt-8">
            <Hero />
          </div>
        </section>

        {/* SidekickDB: no backers, press or testimonials about upstream. */}

        <div className="landing-width mx-auto pt-16 pb-16">
          <BuiltForAI />
        </div>

        <div className="landing-width mx-auto pt-18 pb-24">
          <BatteriesForAI />
        </div>

        <div className="bg-linear-to-b from-[#F7F7F7] to-white">
          <Section id="sync-engine">
            <SyncEngine />
          </Section>
        </div>

        <div className="bg-linear-to-b from-white via-[#F7F7F7] to-white">
          <Section className="py-8 sm:py-8" id="sync-relations">
            <SyncRelations />
          </Section>
        </div>
      </main>
      <Footer />
    </div>
  );
}
