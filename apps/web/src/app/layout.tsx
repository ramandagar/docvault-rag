import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'DocVault — Private Grounded Document Q&A',
  description:
    'Upload private documents, track versions, and get strictly grounded answers with verifiable source citations.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased min-h-screen">{children}</body>
    </html>
  );
}
