import { CalendarClock, Check, PenLine } from 'lucide-react';
import { BrandMark } from './BrandLogo';
import { FacebookIcon, InstagramIcon, TikTokIcon, YoutubeIcon } from './icons/SocialIcons';
import styles from './OrbitVisual.module.css';

export default function OrbitVisual() {
  return <div className={styles.scene} aria-hidden="true">
    <div className={styles.coordinate}>01 / CRIAR · AGENDAR · PUBLICAR</div>
    <svg className={styles.trajectories} viewBox="0 0 440 330" fill="none">
      <ellipse cx="220" cy="165" rx="194" ry="94" transform="rotate(-24 220 165)" />
      <ellipse cx="220" cy="165" rx="142" ry="136" transform="rotate(28 220 165)" />
      <ellipse cx="220" cy="165" rx="184" ry="45" transform="rotate(34 220 165)" />
      <path className={styles.signal} d="M40 211C77 72 354 10 404 110S124 310 40 211Z" />
    </svg>
    <div className={styles.core}><BrandMark /></div>
    {[InstagramIcon, FacebookIcon, YoutubeIcon, TikTokIcon].map((Icon, index) => <span className={styles.satellite} key={index}><Icon size={22} /></span>)}
    <div className={styles.note}><span><PenLine size={13} /> Sua próxima ideia</span><i /><i /><b><CalendarClock size={12} /> No seu ritmo <Check size={12} /></b></div>
    <div className={styles.caption}><span /> Criatividade em movimento.</div>
  </div>;
}
