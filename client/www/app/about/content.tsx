'use client';

import { MainNav } from '@/components/marketingUi';
import { Footer } from '@/components/new-landing/Footer';
import { Section } from '@/components/new-landing/Section';
import { TopWash } from '@/components/new-landing/TopWash';
import { AnimateIn } from '@/components/new-landing/AnimateIn';
import { TabbedCodeExample } from '@/components/new-landing/TabbedCodeExample';
import { TripleDemo } from '@/components/about/TripleDemo';
import { DatalogDemo } from '@/components/about/DatalogDemo';
import { SqlDemo } from '@/components/about/SqlDemo';
import { WALInvalidationDemo } from '@/components/about/WALInvalidationDemo';
import { InstaMLDemo } from '@/components/about/InstaMLDemo';
import { PermissionsDemo } from '@/components/about/PermissionsDemo';
import { OfflineDemo } from '@/components/about/OfflineDemo';
import { MultiTenantDemo } from '@/components/about/MultiTenantDemo';
import {
  SectionTitle,
  SectionSubtitle,
  Subheading,
} from '@/components/new-landing/typography';
import { useState } from 'react';
import { queryExamples } from '@/lib/product/database/examples';
import { motion } from 'motion/react';

// Line animation timing (seconds)
const T_BOX_DUR = 0.3;
// SidekickDB: the values box draws first (upstream's timeline is removed).
const T_BOX_TOP = 0.3;
const T_BOX_RIGHT = T_BOX_TOP + T_BOX_DUR;
const T_BOX_BOTTOM = T_BOX_RIGHT + T_BOX_DUR;
const T_BOX_LEFT = T_BOX_BOTTOM + T_BOX_DUR;

// The "wave" offset — how far behind the settle layer trails the bright layer
const T_WAVE = 0.4;

// Animated line segment with wave effect: muted base → bright front → settled color
function ThreadLine({
  className,
  delay,
  duration,
  direction,
  origin,
  style,
}: {
  className: string;
  delay: number;
  duration: number;
  direction: 'horizontal' | 'vertical';
  origin: string;
  style?: React.CSSProperties;
}) {
  const scale = direction === 'horizontal' ? 'scaleX' : 'scaleY';
  return (
    <>
      <div className={`${className} bg-gray-100`} style={style} />
      <motion.div
        className={`${className} bg-gray-300`}
        initial={{ [scale]: 0 }}
        animate={{ [scale]: 1 }}
        transition={{ duration, delay, ease: 'easeInOut' }}
        style={{ ...style, transformOrigin: origin }}
      />
      <motion.div
        className={`${className} bg-gray-200`}
        initial={{ [scale]: 0 }}
        animate={{ [scale]: 1 }}
        transition={{ duration, delay: delay + T_WAVE, ease: 'easeInOut' }}
        style={{ ...style, transformOrigin: origin }}
      />
    </>
  );
}

function HeroHeader() {
  return (
    <div className="flex flex-col items-center gap-10 text-center lg:flex-row lg:items-center lg:gap-16 lg:text-left">
      <h1 className="text-4xl leading-[1.1] font-normal sm:text-5xl lg:max-w-[60%] lg:text-6xl">
        Building the database for the AI era
      </h1>
      <p className="max-w-xl text-lg text-balance sm:text-xl lg:max-w-lg">
        We started Instant because we believed we needed a new kind of database
        for the future of app development. Now, with agents building more
        software than ever, that need is bigger than ever.
      </p>
    </div>
  );
}

const values = [
  {
    title: 'Sync is the future',
    description:
      "Every app will eventually need real-time sync, optimistic updates, and offline mode. These shouldn't require a team of engineers. They should come for free.",
  },
  {
    title: 'Good abstractions compound',
    description:
      "When the right abstraction exists, it's a waste of tokens to build it again. One coherent package beats ten separate services wired together.",
  },
  {
    title: 'Agents need infrastructure too',
    description:
      'In the AI era, more apps will be built than ever. We need hosting that scales to millions of apps, not just millions of users.',
  },
  {
    title: 'Developer experience is everything',
    description:
      "A 12-line chat app. A single terminal command to get started. Schema, permissions, and queries all in your code. If it's not delightful, we haven't shipped.",
  },
];

function OfflineSection() {
  const [netState, setNetState] = useState<'online' | 'syncing' | 'offline'>(
    'online',
  );
  return (
    <div className="flex flex-col-reverse items-stretch gap-8 md:flex-row md:items-center">
      <div
        className={`min-w-0 grow transition-colors duration-500 lg:px-[40px] lg:py-[37px] ${netState === 'offline' ? 'lg:bg-gray-100' : 'lg:bg-[#F0FAF5]'}`}
      >
        <OfflineDemo onStateChange={setNetState} />
      </div>
      <div className="space-y-4 md:max-w-[440px]">
        <Subheading>Offline by default</Subheading>
        <p className="mt-2 text-lg">
          Instant persists your query results on device automatically. When the
          network drops, queries keep resolving from the cache. Mutations are
          saved to a persistent outbox before they&apos;re ever sent to the
          server.
        </p>
        <p className="mt-2 text-lg">
          When the connection returns, the outbox flushes in order and the
          server reconciles. You don&apos;t enable offline mode. It&apos;s
          already on.
        </p>
      </div>
    </div>
  );
}

function MultiTenantSection() {
  return (
    <div className="flex flex-col items-stretch gap-8 md:flex-row md:items-start">
      <div className="space-y-4 md:max-w-[440px]">
        <Subheading>Multi-tenant Core</Subheading>
        <p className="mt-2 text-lg">
          We designed Instant from the ground up to be multi-tenant. Queries and
          writes include an{' '}
          <code className="rounded bg-gray-100 px-1.5 py-0.5 text-sm">
            appId
          </code>{' '}
          that scopes operations to a specific app.
        </p>
        <p className="mt-2 text-lg">
          The server enforces this scoping, so data is securely partitioned
          between apps without needing to spin up separate hardware.
        </p>
        <p className="mt-2 text-lg">
          This is what allows us to offer a free tier with unlimited apps and no
          pausing.
        </p>
      </div>
      <div className="min-w-0 grow">
        <MultiTenantDemo />
      </div>
    </div>
  );
}

function InstaMLSection() {
  return (
    <div className="flex flex-col items-stretch gap-8 md:flex-row md:items-start">
      <div className="space-y-4 md:max-w-[400px]">
        <Subheading>InstaML: Writing data</Subheading>
        <p className="mt-2 text-lg">
          For writes, developers use InstaML, a simple API for creating,
          updating, deleting, and linking data. On the client, each operation is
          transformed into normalized triple steps. On the server, those steps
          become SQL executed against Postgres.
        </p>
      </div>
      <div className="min-w-0 grow lg:bg-[#F0F5FA] lg:px-[40px] lg:py-[37px]">
        <InstaMLDemo />
      </div>
    </div>
  );
}

function WALSection() {
  return (
    <div className="flex flex-col-reverse items-stretch gap-8 md:flex-row md:items-start">
      <div className="min-w-0 grow lg:bg-[#FFF9F4] lg:px-[40px] lg:py-[37px]">
        <WALInvalidationDemo />
      </div>
      <div className="space-y-4 md:max-w-[440px]">
        <Subheading>Invalidations and the WAL</Subheading>
        <p className="mt-2 text-lg">
          When the server acks a write, we need to make sure all subscribed
          queries get refreshed. We tail Postgres&apos;s Write-Ahead Log (WAL)
          to see which triples changed.
        </p>
        <p className="mt-2 text-lg">
          We also record all active queries as patterns of triples. This lets us
          determine exactly which queries are affected by a change, and send
          invalidation messages via websockets to just those clients.
        </p>
      </div>
    </div>
  );
}

export default function AboutPage() {
  const [filterValue, setFilterValue] = useState(true);
  const toggleFilter = () => setFilterValue((v) => !v);
  return (
    <div className="text-off-black w-full overflow-x-auto">
      <MainNav />

      {/* Hero */}
      <div className="relative pt-16">
        <TopWash />
        <Section className="relative pt-16 pb-6 sm:pt-20 sm:pb-8">
          <HeroHeader />
        </Section>
      </div>

      {/* ── Thread container: values box ── */}
      {/* SidekickDB: upstream's story and timeline, and the line above them, are removed. */}
      <div className="landing-width relative mx-auto">
        {/* What we believe — muted box + animated bright overlay */}
        <div className="relative border border-gray-100">
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse at 50% 40%, #F5F3F0 0%, #FAFAF9 50%, white 100%)',
            }}
          />
          {/* Animated box borders */}
          <ThreadLine
            className="absolute top-0 right-0 left-0 h-px"
            delay={T_BOX_TOP}
            duration={T_BOX_DUR}
            direction="horizontal"
            origin="left"
          />
          <ThreadLine
            className="absolute top-0 right-0 bottom-0 w-px"
            delay={T_BOX_RIGHT}
            duration={T_BOX_DUR}
            direction="vertical"
            origin="top"
          />
          <ThreadLine
            className="absolute right-0 bottom-0 left-0 h-px"
            delay={T_BOX_BOTTOM}
            duration={T_BOX_DUR}
            direction="horizontal"
            origin="right"
          />
          <ThreadLine
            className="absolute top-0 bottom-0 left-0 w-px"
            delay={T_BOX_LEFT}
            duration={T_BOX_DUR}
            direction="vertical"
            origin="bottom"
          />

          <div className="relative px-8 py-12 sm:px-12 sm:py-16">
            <div className="text-center">
              <SectionTitle>What we believe</SectionTitle>
            </div>
            <div className="mt-12 grid grid-cols-1 gap-8 sm:grid-cols-2 md:px-12">
              {values.map((v) => (
                <div key={v.title}>
                  <Subheading>{v.title}</Subheading>
                  <p className="mt-4 text-lg text-gray-600">{v.description}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Vertical connector — fills the gap between the values box and architecture */}
      <div className="relative flex justify-center">
        <div className="relative w-px py-12 sm:py-16">
          <ThreadLine
            className="absolute inset-0"
            delay={T_BOX_LEFT + T_BOX_DUR}
            duration={0.4}
            direction="vertical"
            origin="top"
          />
        </div>
      </div>

      {/* Architecture */}
      <Section className="!pt-0 pb-0 sm:!pt-0 sm:pb-0">
        <div className="flex flex-col items-center text-center">
          {/* Hood line + title share a w-fit wrapper so they're the same width */}
          <div className="relative w-fit">
            <div className="relative h-px">
              <ThreadLine
                className="absolute inset-0"
                delay={T_BOX_LEFT + T_BOX_DUR + 0.4}
                duration={0.5}
                direction="horizontal"
                origin="center"
              />
            </div>
            <motion.div
              className="h-3"
              style={{
                background:
                  'radial-gradient(ellipse at center top, rgba(0,0,0,0.05) 0%, transparent 70%)',
              }}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{
                duration: 0.4,
                delay: T_BOX_LEFT + T_BOX_DUR + 0.4 + 0.5,
              }}
            />
            <SectionTitle>Under the hood</SectionTitle>
          </div>
          <SectionSubtitle>
            Instant looks simple on the surface. A few lines of code and your
            app has a real-time backend. But there&apos;s a lot of interesting
            architecture that makes this possible.
          </SectionSubtitle>
        </div>

        <div className="mt-16 space-y-24">
          {/* 1. Triples */}
          <div className="flex flex-col items-stretch gap-8 md:flex-row md:items-center">
            <div className="space-y-4 md:max-w-[400px]">
              <Subheading>Triples: the foundation</Subheading>
              <p className="mt-2 text-lg">
                All data in Instant is stored as triples:{' '}
                <code className="rounded bg-gray-100 px-1.5 py-0.5 text-sm">
                  [entity, attribute, value]
                </code>
                . A user&apos;s name, a goal&apos;s title, a relation between
                them. They&apos;re all expressed the same way.
              </p>
              <p className="mt-2 text-lg">
                This simple, uniform structure can model any entity and any
                relationship. Because triples work the same on both the frontend
                and backend, we can use the same data model everywhere.
              </p>
            </div>
            <div className="flex min-w-0 grow items-center justify-center lg:bg-[#F0F5FA] lg:px-[40px] lg:py-[37px]">
              <TripleDemo />
            </div>
          </div>

          {/* 2. InstaQL */}
          <AnimateIn>
            <div className="flex flex-col-reverse items-stretch gap-8 md:flex-row md:items-center">
              <div className="lg:bg-surface/20 min-w-0 grow lg:px-[66px] lg:py-[37px]">
                <TabbedCodeExample
                  examples={queryExamples}
                  tabs={[
                    { key: 'query', label: 'InstaQL' },
                    { key: 'result', label: 'Result' },
                    { key: 'sql', label: 'Equivalent SQL', language: 'sql' },
                  ]}
                />
              </div>
              <div className="space-y-4 md:max-w-[440px]">
                <Subheading>InstaQL: Reading data</Subheading>
                <p className="mt-2 text-lg">
                  Developers write InstaQL, a declarative syntax using plain
                  JavaScript objects. You describe the shape of the data you
                  want, and that&apos;s the shape you get back.
                </p>
                <p className="mt-2 text-lg">
                  No joins, no SQL, no GraphQL resolvers. The query language was
                  designed so that the shape of the query mirrors the shape of
                  the result.
                </p>
              </div>
            </div>
          </AnimateIn>

          {/* 3. Datalog on the frontend */}
          <AnimateIn>
            <div className="flex flex-col items-stretch gap-8 md:flex-row md:items-center">
              <div className="space-y-4 md:max-w-[400px]">
                <Subheading>Datalog on the frontend</Subheading>
                <p className="mt-2 text-lg">
                  On the client, InstaQL queries compile to Datalog, a
                  logic-based query language that runs in a lightweight engine
                  right in the browser.
                </p>
                <p className="mt-2 text-lg">
                  This local datalog engine is what makes optimistic updates
                  possible. When you mutate data, the change applies to the
                  local triple store instantly. The engine re-evaluates affected
                  queries and your UI updates before the server even responds.
                </p>
              </div>
              <div className="flex min-w-0 grow items-center justify-center lg:bg-radial lg:from-white lg:to-[#FFF9F4] lg:px-[40px] lg:py-[37px]">
                <DatalogDemo
                  filterValue={filterValue}
                  onToggleFilter={toggleFilter}
                />
              </div>
            </div>
          </AnimateIn>

          {/* 4. SQL on the server */}
          <AnimateIn>
            <div className="flex flex-col-reverse items-stretch gap-8 md:flex-row md:items-center">
              <div className="flex min-w-0 grow items-center justify-center lg:bg-[#F5F3FF] lg:px-[40px] lg:py-[37px]">
                <SqlDemo
                  filterValue={filterValue}
                  onToggleFilter={toggleFilter}
                />
              </div>
              <div className="space-y-4 md:max-w-[440px]">
                <Subheading>SQL on the server</Subheading>
                <p className="mt-2 text-lg">
                  On the server, the same InstaQL queries take a different path.
                  They&apos;re translated into SQL and executed against
                  Postgres.
                </p>
                <p className="mt-2 text-lg">
                  You get the performance and reliability of a battle-tested
                  database. One query language, two execution paths: datalog
                  locally for speed, SQL on the server for truth.
                </p>
              </div>
            </div>
          </AnimateIn>

          {/* 5. InstaML */}
          <AnimateIn>
            <InstaMLSection />
          </AnimateIn>

          {/* 6. Invalidations and the WAL */}
          <AnimateIn>
            <WALSection />
          </AnimateIn>

          {/* 7. Permissions */}
          <AnimateIn>
            <div className="flex flex-col items-stretch gap-8 md:flex-row md:items-center">
              <div className="space-y-4 md:max-w-[400px]">
                <Subheading>Permissions layer</Subheading>
                <p className="mt-2 text-lg">
                  Every read and every write passes through a permission layer
                  based on Google&apos;s Common Expression Language (CEL).
                </p>
                <p className="mt-2 text-lg">
                  Permissions control who can see and change data at a granular
                  level.
                </p>
              </div>
              <div className="min-w-0 grow lg:bg-[#F7F7F8] lg:px-[40px] lg:py-[37px]">
                <PermissionsDemo />
              </div>
            </div>
          </AnimateIn>

          {/* 8. Offline mode */}
          <AnimateIn>
            <OfflineSection />
          </AnimateIn>

          {/* 9. Multi-tenancy */}
          <AnimateIn>
            <MultiTenantSection />
          </AnimateIn>
        </div>
      </Section>

      <Footer />
    </div>
  );
}
