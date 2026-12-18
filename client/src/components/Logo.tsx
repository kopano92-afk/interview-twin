/** The Interview Twin wordmark: two overlapping speech marks, one in ink and one in the accent. */
export function LogoMark() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden>
      <rect x="2" y="5" width="17" height="14" rx="3" fill="var(--ink)" />
      <path d="M6 19v5l5-5" fill="var(--ink)" />
      <rect x="13" y="10" width="17" height="14" rx="3" fill="var(--accent)" />
      <path d="M26 24v4l-5-4" fill="var(--accent)" />
      <circle cx="18.5" cy="17" r="1.3" fill="var(--paper)" />
      <circle cx="24.5" cy="17" r="1.3" fill="var(--paper)" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <>
      <LogoMark />
      Interview <span>Twin</span>
    </>
  );
}
