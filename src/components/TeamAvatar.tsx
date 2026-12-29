interface TeamAvatarProps {
  name: string;
  tag?: string;
  logoUrl?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP = {
  sm: 'w-8 h-8 text-xs rounded-lg',
  md: 'w-11 h-11 text-sm rounded-xl',
  lg: 'w-14 h-14 text-base rounded-2xl',
};

export function TeamAvatar({ name, tag, logoUrl, size = 'md', className = '' }: TeamAvatarProps) {
  const initials = (tag || name || 'TM')
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 3)
    .toUpperCase() || 'TM';

  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt={`${name} logo`}
        className={`${SIZE_MAP[size]} object-cover border border-[#00ffcc]/40 bg-[#141414] shrink-0 ${className}`}
      />
    );
  }

  return (
    <div
      className={`${SIZE_MAP[size]} flex items-center justify-center font-black tracking-wider text-[#00ffcc] bg-gradient-to-br from-[#0e2a24] to-[#111111] border border-[#00ffcc]/35 shadow-[0_0_16px_rgba(0,255,204,0.16)] shrink-0 ${className}`}
      aria-hidden="true"
    >
      {initials}
    </div>
  );
}
