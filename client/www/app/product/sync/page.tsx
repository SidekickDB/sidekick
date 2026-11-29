import type { Metadata } from 'next';
import Content from './content';

const title = 'Sync Engine - SidekickDB';
const description =
  'Make every feature feel immediate, be collaborative, and work offline. No extra code required.';

export const metadata: Metadata = {
  title,
  description,
  twitter: { card: 'summary_large_image' },
};

export default function Page() {
  return <Content />;
}
