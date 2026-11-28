'use client';

import { HeroTitle, SectionSubtitle } from './typography';

// SidekickDB: no demo video. It was upstream's announcement, removed with its
// captions.
// Main Hero component
export function Hero() {
  return (
    <section className="pt-28 pb-8 sm:pt-32 sm:pb-12">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="text-center">
          <HeroTitle>The best backend for AI-coded apps</HeroTitle>
          <SectionSubtitle>
            Give your AI a real backend. You get auth, permissions, storage,
            presence, and streams — everything you need to ship apps your users
            will love.
          </SectionSubtitle>
        </div>
      </div>
    </section>
  );
}
