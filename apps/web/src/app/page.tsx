'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    api
      .me()
      .then(() => router.replace('/workspace'))
      .catch(() => router.replace('/login'));
  }, [router]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#0b0f17] text-slate-400 text-sm">
      Loading DocVault...
    </div>
  );
}
