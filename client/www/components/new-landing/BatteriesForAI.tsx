'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { AnimateIn } from './AnimateIn';
import { RevenueDashboardDemo } from './RevenueDashboardDemo';
import { StreamsDemoJoin } from './StreamsDemoJoin';
import {
  FeatureBody,
  SectionIntro,
  SectionSubtitle,
  SectionTitle,
  Subheading,
} from './typography';

// ─── Auth Demo ───────────────────────────────────────────

export function AuthDemo() {
  const [view, setView] = useState<'form' | 'verify' | 'success'>('form');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [typedCode, setTypedCode] = useState('');
  const timeoutsRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    return () => timeoutsRef.current.forEach(clearTimeout);
  }, []);

  const sched = (fn: () => void, ms: number) => {
    const t = setTimeout(fn, ms);
    timeoutsRef.current.push(t);
  };

  const [avatarSrc, setAvatarSrc] = useState('');

  const preloadAvatar = useCallback(
    (name: string) =>
      fetch(`/api/avatar?name=${encodeURIComponent(name)}&size=48`)
        .then((r) => r.blob())
        .then((blob) => {
          const url = URL.createObjectURL(blob);
          setAvatarSrc(url);
        })
        .catch(() => {
          setAvatarSrc(`/api/avatar?name=${encodeURIComponent(name)}&size=48`);
        }),
    [],
  );

  const handleSendCode = () => {
    const derived = email.includes('@')
      ? email.split('@')[0].charAt(0).toUpperCase() +
        email.split('@')[0].slice(1)
      : 'Friend';
    setName(derived);
    setTypedCode('');
    setView('verify');

    const avatarReady = preloadAvatar(derived);

    const code = '424242';
    let t = 400;
    for (let i = 1; i <= code.length; i++) {
      const text = code.slice(0, i);
      sched(() => setTypedCode(text), t + i * 80);
    }
    t += code.length * 80 + 600;
    sched(() => avatarReady.then(() => setView('success')), t);
  };

  const handleSocial = (provider: string) => {
    setName(provider);
    preloadAvatar(provider).then(() => setView('success'));
  };

  return (
    <div className="flex items-center justify-center rounded-xl p-4">
      <div className="w-full max-w-[280px]">
        <AnimatePresence mode="wait">
          {view === 'form' ? (
            <motion.div
              key="form"
              initial={false}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
              className="rounded-xl bg-white p-5 shadow-sm"
            >
              <p className="mb-3 text-sm font-semibold text-gray-800">
                Sign in
              </p>

              {/* Email input */}
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                onKeyDown={(e) => e.key === 'Enter' && handleSendCode()}
                data-lpignore="true"
                data-1p-ignore
                data-bwignore
                data-form-type="other"
                autoComplete="one-time-code"
                className="w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 font-mono text-sm text-gray-700 placeholder:text-gray-400 focus:border-orange-300 focus:ring-1 focus:ring-orange-200 focus:outline-none"
              />

              {/* Send Code button */}
              <button
                onClick={handleSendCode}
                className="mt-3 w-full rounded-lg bg-orange-500 py-2 text-sm font-medium text-white transition-colors hover:bg-orange-600 active:scale-[0.98]"
              >
                Send Code
              </button>

              {/* Divider */}
              <div className="my-3 flex items-center gap-2">
                <div className="h-px flex-1 bg-gray-200" />
                <span className="text-xs text-gray-400">or</span>
                <div className="h-px flex-1 bg-gray-200" />
              </div>

              {/* Social buttons */}
              <div className="flex justify-center gap-3">
                {(['Google', 'Apple', 'GitHub'] as const).map((provider) => (
                  <button
                    key={provider}
                    onClick={() => handleSocial(provider)}
                    className="flex h-10 w-10 items-center justify-center rounded-lg border border-gray-200 bg-gray-50 text-sm transition-colors hover:border-orange-300 hover:bg-orange-50 active:scale-95"
                  >
                    {provider === 'Google' && <GoogleIcon />}
                    {provider === 'Apple' && <AppleIcon />}
                    {provider === 'GitHub' && <GitHubIcon />}
                  </button>
                ))}
              </div>
            </motion.div>
          ) : view === 'verify' ? (
            <motion.div
              key="verify"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
              className="rounded-xl bg-white p-5 shadow-sm"
            >
              <p className="mb-1 text-sm font-semibold text-gray-800">
                Check your email
              </p>
              <p className="mb-4 text-xs text-gray-500">
                We sent a code to{' '}
                <span className="font-medium text-gray-700">{email}</span>
              </p>

              {/* Code display */}
              <div className="w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-center font-mono text-lg tracking-[0.3em] text-gray-700">
                {typedCode ? (
                  <span>
                    {typedCode}
                    <span className="animate-pulse text-gray-400">|</span>
                  </span>
                ) : (
                  <span className="text-gray-400">------</span>
                )}
              </div>

              {/* Verify button */}
              <div className="mt-3 w-full rounded-lg bg-orange-500 py-2 text-center text-sm font-medium text-white">
                Verify
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="success"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
              className="flex flex-col items-center gap-3 rounded-xl bg-white p-8 shadow-sm"
            >
              <img
                src={avatarSrc}
                alt={name}
                className="h-12 w-12 rounded-full"
              />
              <p className="text-sm font-semibold text-gray-800">
                Welcome, {name}!
              </p>
              <motion.div
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 400, damping: 15 }}
              >
                <svg
                  className="h-6 w-6 text-green-500"
                  fill="none"
                  viewBox="0 0 24 24"
                  strokeWidth={2}
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"
                  />
                </svg>
              </motion.div>
              <a
                href="/docs/auth"
                className="mt-1 text-xs font-medium text-orange-500 transition-colors hover:text-orange-600"
              >
                Add this to your app in 2 minutes →
              </a>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24">
      <path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1Z"
        fill="#4285F4"
      />
      <path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23Z"
        fill="#34A853"
      />
      <path
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18A10.96 10.96 0 0 0 1 12c0 1.77.42 3.45 1.18 4.93l3.66-2.84Z"
        fill="#FBBC05"
      />
      <path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53Z"
        fill="#EA4335"
      />
    </svg>
  );
}

function AppleIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
      <path d="M17.05 20.28c-.98.95-2.05.88-3.08.4-1.09-.5-2.08-.52-3.23 0-1.44.64-2.2.52-3.06-.4C3.79 16.17 4.36 9.63 8.73 9.4c1.27.06 2.15.72 2.9.76.97-.2 1.9-.87 3.05-.79 1.37.1 2.4.65 3.08 1.64-2.8 1.68-2.14 5.37.58 6.41-.54 1.43-1.24 2.83-2.29 3.87ZM12.03 9.33c-.13-2.21 1.67-4.13 3.74-4.33.3 2.55-2.31 4.46-3.74 4.33Z" />
    </svg>
  );
}

function GitHubIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
    </svg>
  );
}

// ─── Permissions Demo ────────────────────────────────────

const permRules = [
  { action: 'read', rule: 'true' },
  { action: 'create', rule: 'isOwner' },
  { action: 'update', rule: 'isOwner' },
  { action: 'delete', rule: 'false' },
];

const permUsers = [
  { id: 'anon', name: 'Anyone' },
  { id: 'alice', name: 'Alice' },
  { id: 'louis', name: 'Louis' },
];

const permOps = ['read', 'create', 'update', 'delete'] as const;

function evaluatePermission(userId: string, op: string): boolean {
  if (op === 'read') return true;
  if (op === 'delete') return false;
  // create & update use isOwner — passes for any logged-in user
  return userId !== 'anon';
}

function PermissionsDemo() {
  const [selectedUser, setSelectedUser] = useState('alice');
  const [selectedOp, setSelectedOp] = useState('read');
  const [userOpen, setUserOpen] = useState(false);
  const [opOpen, setOpOpen] = useState(false);

  const allowed = evaluatePermission(selectedUser, selectedOp);
  const activeRuleIdx = permRules.findIndex((r) => r.action === selectedOp);
  const activeUser = permUsers.find((u) => u.id === selectedUser)!;

  return (
    <div className="space-y-4">
      {/* Query: [User] can [op] → verdict */}
      <div className="flex items-center gap-1.5 text-sm">
        {/* User dropdown */}
        <div className="relative">
          <button
            onClick={() => {
              setUserOpen(!userOpen);
              setOpOpen(false);
            }}
            className="rounded-md bg-white px-2.5 py-1 font-semibold text-gray-800 shadow-sm ring-1 ring-gray-200 transition-colors hover:ring-gray-300"
          >
            {activeUser.name}
            <span className="ml-1 text-gray-400">&#9662;</span>
          </button>
          {userOpen && (
            <div className="absolute top-full left-0 z-10 mt-1 rounded-md bg-white py-1 shadow-lg ring-1 ring-gray-200">
              {permUsers.map((u) => (
                <button
                  key={u.id}
                  onClick={() => {
                    setSelectedUser(u.id);
                    setUserOpen(false);
                  }}
                  className={`block w-full px-3 py-1 text-left text-sm hover:bg-gray-50 ${
                    selectedUser === u.id
                      ? 'font-semibold text-gray-900'
                      : 'text-gray-600'
                  }`}
                >
                  {u.name}
                </button>
              ))}
            </div>
          )}
        </div>
        <span className="text-gray-400">can</span>
        {/* Op dropdown */}
        <div className="relative">
          <button
            onClick={() => {
              setOpOpen(!opOpen);
              setUserOpen(false);
            }}
            className="rounded-md bg-white px-2.5 py-1 font-mono font-semibold text-gray-900 shadow-sm ring-1 ring-gray-200 transition-colors hover:ring-gray-300"
          >
            {selectedOp}
            <span className="ml-1 text-gray-400">&#9662;</span>
          </button>
          {opOpen && (
            <div className="absolute top-full left-0 z-10 mt-1 rounded-md bg-white py-1 shadow-lg ring-1 ring-gray-200">
              {permOps.map((op) => (
                <button
                  key={op}
                  onClick={() => {
                    setSelectedOp(op);
                    setOpOpen(false);
                  }}
                  className={`block w-full px-3 py-1 text-left font-mono text-sm hover:bg-gray-50 ${
                    selectedOp === op
                      ? 'font-semibold text-gray-900'
                      : 'text-gray-600'
                  }`}
                >
                  {op}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="flex-1" />
        <AnimatePresence mode="wait">
          <motion.span
            key={allowed ? 'allowed' : 'denied'}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className={`font-mono text-sm font-semibold ${allowed ? 'text-green-600' : 'text-red-500'}`}
          >
            {allowed ? '✓ allowed' : '✗ denied'}
          </motion.span>
        </AnimatePresence>
      </div>

      {/* Rules table */}
      <div>
        <div className="font-mono text-xs">
          <p className="px-2 py-1 text-gray-400">messages</p>
          <p className="px-2 py-1 pl-6 text-gray-400">allow</p>
          <div className="divide-y divide-gray-100 pl-10">
            {permRules.map((r, i) => (
              <div key={r.action} className="relative px-2 py-1.5">
                {activeRuleIdx === i && (
                  <motion.div
                    layoutId="perm-highlight"
                    className="absolute inset-0 rounded bg-gray-100"
                    transition={{ type: 'spring', stiffness: 500, damping: 35 }}
                  />
                )}
                <span
                  className={`relative font-semibold ${activeRuleIdx === i ? 'text-gray-900' : 'text-gray-400'}`}
                >
                  {r.action}
                </span>
                <span
                  className={`relative ${activeRuleIdx === i ? 'text-gray-600' : 'text-gray-400'}`}
                >
                  : {r.rule}
                </span>
              </div>
            ))}
          </div>
          <p className="px-2 py-1 pl-6 text-gray-400">bind</p>
          <div className="px-2 py-1.5 pl-10">
            <span className="font-semibold text-gray-400">isOwner</span>
            <span className="text-gray-400">: auth.id == data.creator</span>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Main Export ──────────────────────────────────────────

export function BatteriesForAI() {
  return (
    <div className="space-y-16">
      {/* Section header */}
      <AnimateIn>
        <SectionIntro>
          <SectionTitle>Batteries included</SectionTitle>
          <SectionSubtitle>
            As your app grows, you start needing more services. SidekickDB comes
            with a bunch of the fundamental ones built-in, and they're designed
            to work well together.
          </SectionSubtitle>
        </SectionIntro>
      </AnimateIn>

      {/* Features */}
      {/* SidekickDB: no Storage and Presence demos; they ran against
          upstream's hosted docs-feedback app. */}
      <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
        {/* Auth */}
        <AnimateIn className="flex">
          <div className="col-span-1 space-y-4">
            <div>
              <Subheading>Auth</Subheading>
              <FeatureBody>
                Magic Code emails, Sign in with Google, Apple, GitHub, and
                LinkedIn are all built-in with your app. Agents can set these
                methods up in minutes and they're extendable too.
              </FeatureBody>
            </div>
            <div className="bg-radial from-white to-[#FFF9F4] px-5 py-12">
              <AuthDemo />
            </div>
          </div>
        </AnimateIn>

        {/* Permissions */}
        <AnimateIn className="flex">
          <div className="flex flex-col space-y-4">
            <div>
              <Subheading>Permissions</Subheading>
              <FeatureBody>
                Inspired from Google's Zanzibar and Facebook's EntPrivacy, get a
                permission system that lets you write both simple and
                complicated rules.
              </FeatureBody>
            </div>
            <div className="grow bg-radial from-white to-[#F7F7F7] px-5 py-12">
              <PermissionsDemo />
            </div>
          </div>
        </AnimateIn>

        {/* Payments */}
        <AnimateIn className="flex md:col-span-2">
          <div className="flex flex-col space-y-4 lg:grid lg:grid-cols-3 lg:items-center lg:gap-7 lg:space-y-0">
            <div className="col-span-1">
              <Subheading>Payments</Subheading>
              <FeatureBody>
                Build apps that monetize. Easily add one-time purchases,
                subscriptions, or usage-based billing by telling AI to add
                Stripe to your SidekickDB app.
              </FeatureBody>
            </div>
            <div className="grow lg:col-span-2">
              <div className="bg-radial from-white to-[#FFF9F4] px-6 py-6">
                <RevenueDashboardDemo />
              </div>
            </div>
          </div>
        </AnimateIn>
      </div>

      <AnimateIn>
        <div className="flex grid-cols-3 flex-col items-stretch gap-7 lg:grid lg:items-center">
          <div className="col-span-1">
            <Subheading>Streams</Subheading>
            <FeatureBody>
              Broadcast large data streams without worrying about RAM or
              durability. The streams service lets you send infinitely large
              data, and multiple listeners can join at any time.
            </FeatureBody>
          </div>
          <div className="col-span-2">
            <div className="bg-radial from-white to-[#FFF9F4] px-6 py-8">
              <StreamsDemoJoin />
            </div>
          </div>
        </div>
      </AnimateIn>
    </div>
  );
}
