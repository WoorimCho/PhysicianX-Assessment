// SERVER COMPONENT.
//
// There is no 'use client' at the top of this file, so it never ships to the
// browser. In the App Router that is the default: components are server-side
// unless you opt out.
//
// Every App Router app needs exactly one root layout, and it is the only place
// <html> and <body> are rendered.

export const metadata = {
  title: 'CV to profile',
  description: 'Upload a physician CV, review what was extracted, see matching jobs',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      {/*
        suppressHydrationWarning is here for ONE specific reason, and it is worth
        being able to say which: browser extensions write attributes onto <body>
        before React hydrates. Grammarly adds data-gr-ext-installed and
        data-new-gr-c-s-check-loaded, so the server HTML and the browser DOM
        disagree about attributes neither this app nor Next.js wrote.

        It suppresses the warning for THIS ELEMENT ONLY, one level deep. Hydration
        mismatches inside any child still report normally, so this is not a way of
        hiding a real bug -- which is exactly why it goes on <body> and nowhere else.
      */}
      <body
        suppressHydrationWarning
        style={{
          fontFamily: 'system-ui, -apple-system, sans-serif',
          maxWidth: 760,
          margin: '2rem auto',
          padding: '0 1rem',
          lineHeight: 1.5,
        }}
      >
        {children}
      </body>
    </html>
  );
}
