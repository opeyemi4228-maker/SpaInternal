import { notFound } from 'next/navigation';
import { branchOn } from '../../src/lib/branches';
import Institute from '../../src/views/Institute';

export const metadata = { title: 'Skin Institute' };

export default function Page() {
  if (!branchOn('br_institute')) notFound(); // switched off in src/lib/branches.js
  return <Institute />;
}
