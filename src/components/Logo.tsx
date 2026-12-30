export function SiyaChiyaLogo({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="40" height="40" rx="10" fill="#3B2314" />
      <path
        d="M11 18h14v7.5C25 29.09 22.09 32 18.5 32h-1C13.91 32 11 29.09 11 25.5V18Z"
        fill="#FAF8F4"
      />
      <path
        d="M25 20h3a3 3 0 0 1 0 6h-3"
        stroke="#FAF8F4"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M15.5 14c0-2 2-2.8 2-4.8M20.5 14c0-2 2-2.8 2-4.8"
        stroke="#84A98C"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      <path d="M9.5 34.5h17" stroke="#C89B6E" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
