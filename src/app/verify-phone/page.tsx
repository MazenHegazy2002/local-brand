import type { Metadata } from 'next';
import { Suspense } from 'react';
import VerifyPhoneClient from './VerifyPhoneClient';

export const metadata: Metadata = {
  title: 'Verify Phone Number',
  description: 'Activate your Brandyy account via WhatsApp, SMS, or email.',
  robots: {
    index: false,
    follow: false,
  },
};

export default function VerifyPhonePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[hsl(var(--background))] text-sm text-gray-500">
          Loading...
        </div>
      }
    >
      <VerifyPhoneClient />
    </Suspense>
  );
}
