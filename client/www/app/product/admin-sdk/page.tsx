import type { Metadata } from 'next';
import Content from './content';

const title = 'Admin SDK - SidekickDB';
const description =
  'Use SidekickDB on your backend with elevated permissions. Same APIs, server-side power.';

export const metadata: Metadata = {
  title,
  description,
  twitter: { card: 'summary_large_image' },
};

export default function Page() {
  return <Content />;
}
