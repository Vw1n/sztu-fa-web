import { useResilientImage } from '../Teams/useResilientImage';
import './TeamLogo.css';

interface TeamLogoProps {
  name: string;
  src?: string | null;
  className?: string;
}

/** 所有球队入口共用相同的图片重试和占位规则。 */
export function TeamLogo({ name, src, className = '' }: TeamLogoProps) {
  const image = useResilientImage(src);
  if (src?.trim() && !image.failed) {
    return <img className={`teamBadge ${className}`} src={image.src} alt={name} onError={image.onError} loading="lazy" decoding="async" />;
  }
  const initials = Array.from(name.trim()).slice(0, 2).join('') || '球队';
  return <span className={`teamBadge teamBadgeFallback ${className}`} role="img" aria-label={`${name}队徽占位`}><span>{initials}</span></span>;
}
