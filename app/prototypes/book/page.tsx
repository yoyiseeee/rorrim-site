'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import { lastEdition } from '../../components/publication/journey';
import { specimen } from '../../components/publication/specimen';

const Proof = dynamic(async () => {
  const Publication = (await import('../../components/publication/Publication')).default;
  return function BookProof() {
    const [journey] = useState(() => new URLSearchParams(location.search).has('sample') ? specimen() : lastEdition() ?? specimen());
    return <Publication journey={journey} />;
  };
}, { ssr: false });

export default function BookPage() {
  return <div style={{ position: 'fixed', inset: 0, background: 'black' }}><Proof /></div>;
}
