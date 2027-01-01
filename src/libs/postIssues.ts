import { formatIssue } from './postFormats';
import { getPublishingIssue } from './postValidation';
import { zonedDateTimeToIso } from './timeZones';
import { validateYouTubeOptions } from './youtubeMetadata';
import { SOCIAL_PLATFORMS, type PostDestination, type SocialPlatform } from '@/src/types/post';

export type IssueField = 'networks' | 'format' | 'account' | 'caption' | 'media' | 'options' | 'schedule';
export interface PostIssue {
  field: IssueField;
  platform?: SocialPlatform;
  message: string;
  /** Not filled in yet, as opposed to filled in with something the network refuses. */
  missing: boolean;
  /** Id of the control to fix, when the field has several. */
  target?: string;
}
export interface PostIssuesInput {
  caption: string;
  mediaUrls: string[];
  /** One per selected network, already with the default account and format. */
  destinations: PostDestination[];
  tiktok: {
    title: string;
    creatorError: string;
    maxSeconds: number | null;
    videoSeconds: number | null;
    privacyLevel: string;
    consent: boolean;
    commercial: boolean;
    brandOrganic: boolean;
    brandContent: boolean;
  };
  /** Null when publishing right away. */
  schedule: { date: string; time: string; timeZone: string } | null;
  now: number;
}

export const platformNames: Record<SocialPlatform, string> = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', youtube: 'YouTube' };
const acceptedMedia: Record<SocialPlatform, string[]> = { instagram: ['ok.jpg'], facebook: ['ok.jpg'], tiktok: ['ok.mp4'], youtube: ['ok.mp4'] };

/** Everything that stops the post from going out, each tied to the field that fixes it. */
export function postIssues(input: PostIssuesInput): PostIssue[] {
  const issues: PostIssue[] = [];
  if (!input.destinations.length) issues.push({ field: 'networks', missing: true, message: 'Escolha ao menos uma rede.' });
  const ordered = [...input.destinations].sort((a, b) => SOCIAL_PLATFORMS.indexOf(a.platform) - SOCIAL_PLATFORMS.indexOf(b.platform));
  for (const destination of ordered) {
    const { platform } = destination;
    const add = (field: IssueField, message: string, missing = false, target?: string) => issues.push({ field, platform, message, missing, target });
    const media = destination.mediaUrls ?? input.mediaUrls;
    if (!destination.accountId) add('account', `Escolha o perfil do ${platformNames[platform]}.`, true);

    // The server rules answer for text and media together: probing with one side valid isolates the other.
    const mediaIssue = getPublishingIssue(platform, 'ok', media);
    if (mediaIssue) add('media', mediaIssue, !media.length);
    else {
      const wrongFormat = formatIssue(platform, destination.format, media);
      if (wrongFormat) add('format', wrongFormat);
    }
    const options = platform === 'youtube' ? destination.youtube : undefined;
    if (options) {
      const optionsIssue = validateYouTubeOptions(options);
      if (optionsIssue) add('options', optionsIssue, !options.title.trim(), 'youtube-title');
    } else {
      const text = (platform === 'tiktok' && input.tiktok.title.trim()) || destination.caption || input.caption;
      const captionIssue = getPublishingIssue(platform, text, mediaIssue ? acceptedMedia[platform] : media);
      if (captionIssue) add('caption', captionIssue, !text.trim());
    }

    if (platform === 'tiktok') {
      const { tiktok } = input;
      if (tiktok.maxSeconds === null) { if (destination.accountId) add('options', tiktok.creatorError || 'Consultando as opções da conta do TikTok…', !tiktok.creatorError); }
      else if (!mediaIssue && tiktok.videoSeconds === null) add('media', 'Ainda não foi possível ler a duração do vídeo para o TikTok.', true);
      else if (!mediaIssue && tiktok.videoSeconds! > tiktok.maxSeconds) add('media', `O vídeo passa do limite de ${tiktok.maxSeconds} segundos da sua conta do TikTok.`);
      if (!tiktok.privacyLevel) add('options', 'Escolha quem pode assistir ao vídeo no TikTok.', true, 'tiktok-privacy');
      if (tiktok.commercial && !tiktok.brandOrganic && !tiktok.brandContent) add('options', 'Diga se o conteúdo promove a sua marca, a de terceiros ou ambas.', true, 'tiktok-commercial-content');
      if (tiktok.brandContent && tiktok.privacyLevel === 'SELF_ONLY') add('options', 'Conteúdo de marca de terceiros não pode ser visível só para você.', false, 'tiktok-privacy');
      if (!tiktok.consent) add('options', 'Confirme os direitos sobre o vídeo no TikTok.', true, 'tiktok-consent');
    }
    if (input.schedule && destination.scheduledFor && Date.parse(destination.scheduledFor) <= input.now) add('schedule', `O horário do ${platformNames[platform]} já passou.`);
  }
  if (input.schedule) {
    const { date, time, timeZone } = input.schedule;
    const at = zonedDateTimeToIso(date, time, timeZone);
    if (!date || !time) issues.push({ field: 'schedule', missing: true, message: 'Escolha a data e o horário.' });
    else if (!at) issues.push({ field: 'schedule', missing: false, message: 'Esse horário não existe nesse fuso. Escolha outro.' });
    else if (Date.parse(at) <= input.now) issues.push({ field: 'schedule', missing: false, message: 'Essa data e horário já passaram.' });
  }
  return issues;
}

const pageOrder: IssueField[] = ['networks', 'format', 'account', 'caption', 'media', 'schedule', 'options'];
/** The issue nearest the top of the editor. */
export function firstIssue(issues: PostIssue[]): PostIssue | undefined {
  return [...issues].sort((a, b) => pageOrder.indexOf(a.field) - pageOrder.indexOf(b.field))[0];
}
