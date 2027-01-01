'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Bookmark,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Copy,
  Film,
  FileText,
  Hash,
  Heart,
  ImagePlus,
  ListPlus,
  LoaderCircle,
  MessageCircle,
  Plus,
  RotateCcw,
  Send,
  Settings2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { EditorConfirm, FieldIssues, SaveStatus } from '@/src/components/EditorFeedback';
import { useDraftAutosave } from '@/src/components/useDraftAutosave';
import { firstIssue, postIssues, type PostIssue } from '@/src/libs/postIssues';
import { historyEventLabel } from '@/src/libs/postHistory';
import { nextQueueSlotsAction } from '@/src/app/actions/automationActions';
import { listPostAccounts } from '@/src/app/actions/destinationActions';
import { requestCaption } from '@/src/libs/captionClient';
import { POST_FORMATS } from '@/src/libs/postFormats';
import { useSchedulerStore } from '@/src/store/useSchedulerStore';
import { getTikTokCreatorInfoForPost } from '@/src/app/actions/socialAccountActions';
import {
  createScheduledPost,
  deleteScheduledPost,
  duplicatePostAsDraft,
  retryFailedPost,
  updateScheduledPost,
} from '@/src/app/actions/postActions';
import { uploadMediaFiles } from '@/src/app/actions/uploadActions';
import {
  InstagramIcon,
  FacebookIcon,
  TikTokIcon,
  YoutubeIcon,
} from '@/src/components/icons/SocialIcons';
import {
  COMMON_TIME_ZONES,
  getDateTimeInputValues,
  getDeviceTimeZone,
  isValidTimeZone,
  zonedDateTimeToIso,
} from '@/src/libs/timeZones';
import { canRetryPost } from '@/src/libs/postValidation';
import type {
  PostDestination,
  PostRecord,
  SocialPlatform,
  TikTokPrivacyLevel,
} from '@/src/types/post';

const platforms: {
  id: SocialPlatform;
  label: string;
  Icon: typeof InstagramIcon;
  activeClass: string;
  badgeClass: string;
}[] = [
  {
    id: 'instagram',
    label: 'Instagram',
    Icon: InstagramIcon,
    activeClass: 'border-pink-400/50 bg-pink-500/15 text-pink-200 shadow-sm shadow-pink-500/10',
    badgeClass: 'bg-gradient-to-tr from-amber-500 via-pink-500 to-purple-600 text-white',
  },
  {
    id: 'facebook',
    label: 'Facebook',
    Icon: FacebookIcon,
    activeClass: 'border-blue-400/50 bg-blue-500/15 text-blue-200 shadow-sm shadow-blue-500/10',
    badgeClass: 'bg-blue-600 text-white',
  },
  {
    id: 'tiktok',
    label: 'TikTok',
    Icon: TikTokIcon,
    activeClass: 'border-cyan-300/50 bg-cyan-400/15 text-accent shadow-sm shadow-cyan-400/10',
    badgeClass: 'bg-slate-900 border border-cyan-400/40 text-[#67e8f9]',
  },
  {
    id: 'youtube',
    label: 'YouTube',
    Icon: YoutubeIcon,
    activeClass: 'border-red-400/50 bg-red-500/15 text-negative shadow-sm shadow-red-500/10',
    badgeClass: 'bg-red-600 text-white',
  },
];

const MAX_FILES = 10;
const MAX_TOTAL_UPLOAD_BYTES = 95 * 1024 * 1024;
const MAX_CAPTION_LENGTH = 5000;
const INSTAGRAM_CAPTION_LIMIT = 2200;
const TIKTOK_PRIVACY_LABELS: Record<TikTokPrivacyLevel, string> = {
  PUBLIC_TO_EVERYONE: 'Público',
  FOLLOWER_OF_CREATOR: 'Seguidores',
  MUTUAL_FOLLOW_FRIENDS: 'Amigos',
  SELF_ONLY: 'Somente você (Privado)',
};

type PendingAction =
  | 'schedule'
  | 'draft'
  | 'duplicate'
  | 'retry'
  | 'delete'
  | null;

function isVideoMediaUrl(url: string): boolean {
  return /\.(mp4|mov|webm)(?:[?#]|$)/i.test(url);
}

function getDefaultFacebookFormat(mediaUrls: string[]) {
  return mediaUrls.length === 1 && /\.mp4(?:[?#]|$)/i.test(mediaUrls[0])
    ? 'video'
    : 'feed';
}

function dateInputValue(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function initialScheduledDate(
  selectedPost: PostRecord | null,
  selectedDate: Date | null,
) {
  const date = selectedPost?.scheduledFor
    ? new Date(selectedPost.scheduledFor)
    : new Date(selectedDate ?? new Date());
  if (!selectedPost?.scheduledFor) {
    date.setHours(12, 0, 0, 0);
    if (date <= new Date()) date.setDate(date.getDate() + 1);
  }
  return date;
}

export default function CreatePostModal() {
  const { isModalOpen, selectedDate, selectedPost } = useSchedulerStore();
  if (!isModalOpen) return null;

  return (
    <PostModalContent
      key={`${selectedPost?._id ?? 'new'}:${selectedDate?.getTime() ?? 0}`}
      selectedDate={selectedDate}
      selectedPost={selectedPost}
    />
  );
}

function PostModalContent({
  selectedDate,
  selectedPost,
}: {
  selectedDate: Date | null;
  selectedPost: PostRecord | null;
}) {
  const router = useRouter();
  const { closeModal, openModal } = useSchedulerStore();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    const previous =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog?.showModal();
    return () => {
      dialog?.close();
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, []);

  const [timeZone, setTimeZone] = useState(() => {
    const storedTimeZone = selectedPost?.timeZone;
    return typeof storedTimeZone === 'string' && isValidTimeZone(storedTimeZone)
      ? storedTimeZone
      : getDeviceTimeZone();
  });

  const [selectedPlatforms, setSelectedPlatforms] = useState<SocialPlatform[]>(
    () => selectedPost?.platforms ?? [],
  );
  const [destinations, setDestinations] = useState<PostDestination[]>(
    () => selectedPost?.destinations ?? [],
  );

  // Whether the user wants custom per-network dates instead of the unified default date
  const [useCustomSchedulePerNetwork, setUseCustomSchedulePerNetwork] =
    useState<boolean>(() => {
      const dests = selectedPost?.destinations ?? [];
      if (dests.length <= 1) return false;
      // A draft may have a time for only some of its networks.
      if (selectedPost?.status === 'draft') return dests.some((d) => d.scheduledFor);
      return new Set(dests.map((d) => d.scheduledFor).filter(Boolean)).size > 1;
    });

  // Active tab in "Legenda": 'all' or a specific platform
  const [activeCaptionTab, setActiveCaptionTab] = useState<
    'all' | SocialPlatform
  >('all');

  // Toggle for advanced settings drawer/section in column 3
  const profileCount = destinations.filter(d => selectedPlatforms.includes(d.platform) && d.accountId).length;
  const [showAdvancedSettings, setShowAdvancedSettings] = useState(true);
  const [mobilePreview, setMobilePreview] = useState(false);

  // Confirmation dialogs (mLabs-style schedule confirmation & unsaved changes guard)
  const [confirmScheduleModal, setConfirmScheduleModal] = useState<
    null | { publishNow: boolean }
  >(null);
  const [confirming, setConfirming] = useState<'leave' | 'delete' | 'retry' | null>(null);
  // Which button was pressed with something missing: from then on, empty fields are pointed out too.
  const [attempted, setAttempted] = useState<'schedule' | 'now' | null>(null);
  // Accounts and network defaults fill themselves in; only what the user does is worth saving.
  const [touched, setTouched] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Preview state
  const [previewPlatform, setPreviewPlatform] = useState<SocialPlatform>(
    () => selectedPost?.platforms?.[0] ?? 'instagram',
  );
  const [previewMediaIndex, setPreviewMediaIndex] = useState(0);

  const [accounts, setAccounts] = useState<
    Awaited<ReturnType<typeof listPostAccounts>>['accounts']
  >([]);
  const [accountNotice, setAccountNotice] = useState('Carregando contas...');

  useEffect(() => {
    let active = true;
    void listPostAccounts()
      .then((result) => {
        if (!active) return;
        setAccounts(result.accounts);
        setAccountNotice(
          result.error ||
            (result.accounts.length
              ? ''
              : 'Nenhuma conta conectada. Você pode salvar como rascunho ou conectar contas em Contas Sociais.'),
        );
        // Auto-assign default connected account for any destination that does not have an accountId yet
        if (result.accounts.length > 0) {
          setDestinations((current) => {
            const next = [...current];
            for (const p of ['instagram', 'facebook', 'tiktok', 'youtube'] as const) {
              const firstAccount = result.accounts.find((a) => a.platform === p);
              if (!firstAccount) continue;
              const existingIdx = next.findIndex((d) => d.platform === p);
              if (existingIdx === -1) {
                next.push({
                  platform: p,
                  accountId: firstAccount.id,
                  format: p === 'instagram' || p === 'facebook' ? 'feed' : 'video',
                });
              } else if (!next[existingIdx].accountId) {
                next[existingIdx] = {
                  ...next[existingIdx],
                  accountId: firstAccount.id,
                };
              }
            }
            return next;
          });
        }
      })
      .catch(() => {
        if (active) setAccountNotice('Não foi possível carregar as contas.');
      });
    return () => {
      active = false;
    };
  }, []);

  function updateDestination(
    platform: SocialPlatform,
    patch: Partial<PostDestination>,
  ) {
    if (platform === 'tiktok') {
      if ('mediaUrls' in patch) setVideoDurationSeconds(null);
      if ('accountId' in patch) {
        setTikTokCreatorInfo(null);
        setTikTokPrivacyLevel('');
      }
    }
    setDestinations((current) => {
      const existing = current.find((d) => d.platform === platform);
      const defaultAccountId =
        existing?.accountId ||
        accounts.find((a) => a.platform === platform)?.id ||
        '';
      const defaultFormat =
        platform === 'facebook'
          ? getDefaultFacebookFormat(mediaUrls)
          : platform === 'instagram'
            ? 'feed'
            : 'video';
      return [
        ...current.filter((d) => d.platform !== platform),
        {
          platform,
          accountId: defaultAccountId,
          format: defaultFormat,
          ...existing,
          ...patch,
        },
      ];
    });
  }

  const [initialDateTime] = useState(() => {
    const planned = selectedPost?.scheduledFor ?? selectedPost?.suggestedFor;
    if (selectedPost && planned) {
      const zone =
        typeof selectedPost.timeZone === 'string' &&
        isValidTimeZone(selectedPost.timeZone)
          ? selectedPost.timeZone
          : getDeviceTimeZone();
      return getDateTimeInputValues(planned, zone);
    }
    return {
      date: dateInputValue(initialScheduledDate(selectedPost, selectedDate)),
      time: '12:00',
    };
  });
  const [scheduledDate, setScheduledDate] = useState(initialDateTime.date);
  const [time, setTime] = useState(initialDateTime.time);
  const [caption, setCaption] = useState(selectedPost?.caption ?? '');
  const [tiktokTitle, setTikTokTitle] = useState(
    selectedPost?.tiktokTitle ?? '',
  );
  const [tiktokPrivacyLevel, setTikTokPrivacyLevel] = useState<
    TikTokPrivacyLevel | ''
  >(selectedPost?.tiktokPrivacyLevel ?? '');
  const [tiktokAllowComments, setTikTokAllowComments] = useState(
    selectedPost?.tiktokAllowComments ?? true,
  );
  const [tiktokAllowDuet, setTikTokAllowDuet] = useState(
    selectedPost?.tiktokAllowDuet ?? true,
  );
  const [tiktokAllowStitch, setTikTokAllowStitch] = useState(
    selectedPost?.tiktokAllowStitch ?? true,
  );
  const [tiktokCommercialContent, setTikTokCommercialContent] = useState(
    selectedPost?.tiktokCommercialContent ?? false,
  );
  const [tiktokBrandOrganic, setTikTokBrandOrganic] = useState(
    selectedPost?.tiktokBrandOrganic ?? false,
  );
  const [tiktokBrandContent, setTikTokBrandContent] = useState(
    selectedPost?.tiktokBrandContent ?? false,
  );
  const [tiktokConsent, setTikTokConsent] = useState<boolean>(
    Boolean(selectedPost?.tiktokConsentAt),
  );
  const [tiktokCreatorInfo, setTikTokCreatorInfo] = useState<{
    creatorNickname: string;
    privacyLevelOptions: string[];
    commentDisabled: boolean;
    duetDisabled: boolean;
    stitchDisabled: boolean;
    maxVideoPostDurationSeconds: number;
  } | null>(null);
  const [tiktokPublicPostingAllowed, setTikTokPublicPostingAllowed] =
    useState(false);
  const [tiktokCreatorInfoError, setTikTokCreatorInfoError] = useState('');
  const [videoDurationSeconds, setVideoDurationSeconds] = useState<
    number | null
  >(null);
  const [mediaUrls, setMediaUrls] = useState<string[]>(
    () => selectedPost?.mediaUrls ?? [],
  );
  const [isUploading, setIsUploading] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [isWriting, setIsWriting] = useState(false);
  const [writingError, setWritingError] = useState({ text: '', automation: false });
  const [replacedText, setReplacedText] = useState<{ tab: 'all' | SocialPlatform; before: string; after: string } | null>(null);
  const [queueStatus, setQueueStatus] = useState<{ busy: boolean; error: string }>({ busy: false, error: '' });
  const fileInputRef = useRef<HTMLInputElement>(null);

  const hasTikTokSelected = selectedPlatforms.includes('tiktok');
  const tiktokAccountId =
    destinations.find((d) => d.platform === 'tiktok')?.accountId ||
    accounts.find((a) => a.platform === 'tiktok')?.id;
  const tiktokMediaUrl = (destinations.find((d) => d.platform === 'tiktok')
    ?.mediaUrls ?? mediaUrls)[0];

  useEffect(() => {
    if (!hasTikTokSelected || !tiktokMediaUrl) return;
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () =>
      setVideoDurationSeconds(
        Number.isFinite(video.duration) ? video.duration : null,
      );
    video.onerror = () => setVideoDurationSeconds(null);
    video.src = tiktokMediaUrl;
    return () => {
      video.onloadedmetadata = null;
      video.onerror = null;
      video.removeAttribute('src');
      video.load();
    };
  }, [hasTikTokSelected, tiktokMediaUrl]);

  useEffect(() => {
    if (!hasTikTokSelected || !tiktokAccountId) return;

    let active = true;
    void getTikTokCreatorInfoForPost(tiktokAccountId)
      .then((result) => {
        if (!active) return;
        if (!result.success) {
          setTikTokCreatorInfo(null);
          setTikTokCreatorInfoError(result.error);
          return;
        }

        const { creatorInfo } = result;
        setTikTokCreatorInfo(creatorInfo);
        setTikTokCreatorInfoError('');
        setTikTokPublicPostingAllowed(result.publicPostingAllowed);
        setTikTokAllowComments((value) =>
          creatorInfo.commentDisabled ? false : value,
        );
        setTikTokAllowDuet((value) =>
          creatorInfo.duetDisabled ? false : value,
        );
        setTikTokAllowStitch((value) =>
          creatorInfo.stitchDisabled ? false : value,
        );
        setTikTokPrivacyLevel((current) => {
          if (
            current &&
            creatorInfo.privacyLevelOptions.includes(current) &&
            (result.publicPostingAllowed || current === 'SELF_ONLY')
          ) {
            return current;
          }
          // Auto-select default valid privacy level so the user isn't blocked unnecessarily
          if (!result.publicPostingAllowed && creatorInfo.privacyLevelOptions.includes('SELF_ONLY')) {
            return 'SELF_ONLY';
          }
          const firstValid = creatorInfo.privacyLevelOptions.find((opt) =>
            Object.prototype.hasOwnProperty.call(TIKTOK_PRIVACY_LABELS, opt),
          ) as TikTokPrivacyLevel | undefined;
          return firstValid ?? '';
        });
      })
      .catch((error) => {
        console.error('Erro ao carregar as opções do TikTok:', error);
        if (active) {
          setTikTokCreatorInfo(null);
          setTikTokCreatorInfoError(
            'Não foi possível consultar a conta TikTok. Tente novamente.',
          );
        }
      });

    return () => {
      active = false;
    };
  }, [hasTikTokSelected, tiktokAccountId]);

  const isBusy = pendingAction !== null;
  const lockedPost =
    selectedPost?.status === 'published' ||
    selectedPost?.status === 'processing' ||
    selectedPost?.publishMayHaveSucceeded === true;

  const canAutosave = !lockedPost && (!selectedPost || selectedPost.status === 'draft');

  // Keep a date the user chose or imported; an untouched default is not a plan.
  const hasPlannedDate =
    Boolean(selectedPost?.scheduledFor ?? selectedPost?.suggestedFor) ||
    (!selectedPost && selectedDate !== null) ||
    scheduledDate !== initialDateTime.date ||
    time !== initialDateTime.time;
  const plannedDestinations: PostDestination[] = selectedPlatforms.map((platform) => {
    const existing = destinations.find((d) => d.platform === platform);
    return {
      ...existing,
      platform,
      accountId: existing?.accountId || accounts.find((a) => a.platform === platform)?.id || '',
      format:
        existing?.format ??
        (platform === 'facebook'
          ? getDefaultFacebookFormat(mediaUrls)
          : platform === 'instagram'
            ? 'feed'
            : 'video'),
      // All networks share one date unless the user asked for a date per network.
      scheduledFor: useCustomSchedulePerNetwork ? existing?.scheduledFor || undefined : undefined,
    };
  });
  const draftInput = {
    caption,
    platforms: selectedPlatforms,
    destinations: plannedDestinations,
    scheduledFor: null as string | null,
    suggestedFor: hasPlannedDate ? zonedDateTimeToIso(scheduledDate, time, timeZone) : null,
    timeZone,
    mediaUrls,
    tiktokTitle,
    tiktokPrivacyLevel: tiktokPrivacyLevel || null,
    tiktokAllowComments,
    tiktokAllowDuet,
    tiktokAllowStitch,
    tiktokCommercialContent,
    tiktokBrandOrganic,
    tiktokBrandContent,
    tiktokConsent,
  };
  const hasContent =
    Boolean(caption.trim()) ||
    mediaUrls.length > 0 ||
    (hasTikTokSelected && Boolean(tiktokTitle.trim())) ||
    plannedDestinations.some((d) => d.caption?.trim() || d.youtube);
  const autosave = useDraftAutosave({
    active: canAutosave && touched,
    // Picking a network alone does not start a draft, but it does change an existing one.
    savable: hasContent || Boolean(selectedPost && selectedPlatforms.length),
    snapshot: JSON.stringify(draftInput),
    input: draftInput,
    postId: selectedPost?._id ?? null,
    onLeave: () => router.refresh(),
  });
  const postId = autosave.draftId;
  const unsaved = !lockedPost && touched && autosave.dirty;

  const findIssues = (publishNow: boolean, at: number) =>
    postIssues({
      caption,
      mediaUrls,
      destinations: plannedDestinations,
      tiktok: {
        title: tiktokTitle,
        creatorError: tiktokCreatorInfoError,
        maxSeconds: tiktokCreatorInfo?.maxVideoPostDurationSeconds ?? null,
        videoSeconds: videoDurationSeconds,
        privacyLevel: tiktokPrivacyLevel,
        consent: tiktokConsent,
        commercial: tiktokCommercialContent,
        brandOrganic: tiktokBrandOrganic,
        brandContent: tiktokBrandContent,
      },
      schedule: publishNow ? null : { date: scheduledDate, time, timeZone },
      now: at,
    });
  const issues = lockedPost
    ? []
    : findIssues(attempted === 'now', now).filter((issue) => attempted || !issue.missing);
  const has = (field: PostIssue['field'], target?: string) =>
    issues.some((issue) => issue.field === field && issue.target === target) || undefined;

  const showIssue = (issue: PostIssue) => {
    if (issue.field === 'options') setShowAdvancedSettings(true);
    if (issue.field === 'caption' && issue.platform) {
      const own = issue.platform === 'tiktok' ? tiktokTitle.trim() : plannedDestinations.find((d) => d.platform === issue.platform)?.caption;
      setActiveCaptionTab(own ? issue.platform : 'all');
    }
    window.setTimeout(() => {
      const name = issue.field === 'options' ? `options-${issue.platform}` : issue.field;
      const box = dialogRef.current?.querySelector(`[data-field="${name}"]`);
      const control = (issue.target && document.getElementById(issue.target)) || box?.querySelector<HTMLElement>('textarea, select:enabled, input:enabled:not([type=file]), button:enabled');
      (control || box)?.scrollIntoView({ block: 'center' });
      control?.focus({ preventScroll: true });
    });
  };

  const requestPublish = (publishNow: boolean, at: number) => {
    const first = firstIssue(findIssues(publishNow, at));
    setErrorMessage('');
    setNow(at);
    setAttempted(publishNow ? 'now' : 'schedule');
    if (first) showIssue(first);
    else setConfirmScheduleModal({ publishNow });
  };

  const finish = (stored = false) => {
    closeModal();
    // Autosaves do not touch the page behind the editor.
    if (stored || autosave.status.state !== 'idle') router.refresh();
  };

  const handleRequestClose = async () => {
    if (isBusy || isUploading) return;
    if (confirmScheduleModal || confirming) {
      setConfirmScheduleModal(null);
      setConfirming(null);
      return;
    }
    if (!unsaved || (canAutosave && !postId && !hasContent)) return finish();
    if (canAutosave) {
      setPendingAction('draft');
      const stored = await autosave.flush();
      setPendingAction(null);
      if (stored) return finish(true);
    }
    setConfirming('leave');
  };

  const discardChanges = async () => {
    await autosave.hold();
    finish();
  };

  const timeZoneOptions = [...new Set([timeZone, ...COMMON_TIME_ZONES])];
  const previewDest = destinations.find((d) => d.platform === previewPlatform);
  const previewDestinationTime = useCustomSchedulePerNetwork
    ? previewDest?.scheduledFor
    : undefined;
  const previewDateTime = previewDestinationTime
    ? getDateTimeInputValues(previewDestinationTime, timeZone)
    : { date: scheduledDate, time };
  const previewMediaUrls = previewDest?.mediaUrls ?? mediaUrls;
  const previewPlatformDetails =
    platforms.find((platform) => platform.id === previewPlatform) ??
    platforms[0];
  const previewAccountName =
    accounts.find((a) => a.id === previewDest?.accountId)?.name ||
    accounts.find((a) => a.platform === previewPlatform)?.name ||
    previewPlatformDetails.label;

  const minDateValue = getDateTimeInputValues(
    new Date().toISOString(),
    timeZone,
  ).date;

  const imageCount = mediaUrls.filter((u) => !isVideoMediaUrl(u)).length;
  const videoCount = mediaUrls.filter((u) => isVideoMediaUrl(u)).length;

  const currentTabText =
    activeCaptionTab === 'all'
      ? caption
      : activeCaptionTab === 'tiktok'
        ? tiktokTitle
        : (destinations.find((d) => d.platform === activeCaptionTab)?.caption ??
          '');

  const hashtagCount = (
    (currentTabText || caption).match(/#[\p{L}\p{N}_]+/gu) ?? []
  ).length;

  function setTabText(tab: 'all' | SocialPlatform, text: string) {
    if (tab === 'all') setCaption(text);
    else if (tab === 'tiktok') setTikTokTitle(text);
    else updateDestination(tab, { caption: text });
  }

  async function writeWithAi() {
    if (isWriting) return;
    const tab = activeCaptionTab;
    const target = tab === 'all' ? undefined : tab;
    const destination = destinations.find((d) => d.platform === (target ?? selectedPlatforms[0]));
    const before = currentTabText;
    const source = before || caption;
    setIsWriting(true);
    setWritingError({ text: '', automation: false });
    setReplacedText(null);
    const result = await requestCaption(
      { platforms: selectedPlatforms, target, format: target || selectedPlatforms.length === 1 ? destination?.format : undefined, theme: '', text: source },
      ((target && destination?.mediaUrls) || mediaUrls).map((url) => ({ url, isVideo: isVideoMediaUrl(url) })),
    );
    setIsWriting(false);
    if (!result.success) {
      setWritingError({ text: result.error, automation: result.stop });
      return;
    }
    const after = result.caption.slice(0, tab === 'tiktok' ? 2200 : MAX_CAPTION_LENGTH);
    setTabText(tab, after);
    setReplacedText({ tab, before, after });
    const youtube = destinations.find((d) => d.platform === 'youtube')?.youtube;
    if (selectedPlatforms.includes('youtube') && youtube && !youtube.title.trim() && result.youtubeTitle) {
      updateDestination('youtube', { youtube: { ...youtube, title: result.youtubeTitle } });
    }
  }

  async function fillNextQueueSlot() {
    if (queueStatus.busy) return;
    setQueueStatus({ busy: true, error: '' });
    try {
      const result = await nextQueueSlotsAction(1, [], postId ?? undefined);
      if (!result.success) {
        setQueueStatus({ busy: false, error: result.error });
        return;
      }
      const next = getDateTimeInputValues(result.slots[0], timeZone);
      setScheduledDate(next.date);
      setTime(next.time);
      if (!useCustomSchedulePerNetwork) {
        setDestinations((current) => current.map((d) => ({ ...d, scheduledFor: undefined })));
      }
      setQueueStatus({ busy: false, error: '' });
    } catch {
      setQueueStatus({ busy: false, error: 'Não foi possível consultar a fila. Tente de novo.' });
    }
  }

  const togglePlatform = (platform: SocialPlatform) => {
    setSelectedPlatforms((current) => {
      const isSelected = current.includes(platform);
      const next = isSelected
        ? current.filter((value) => value !== platform)
        : [...current, platform];

      if (!isSelected) {
        setPreviewPlatform(platform);
        const firstAcc = accounts.find((a) => a.platform === platform);
        const allVideos =
          mediaUrls.length === 1 && isVideoMediaUrl(mediaUrls[0]);
        const defaultFormat =
          platform === 'instagram'
            ? mediaUrls.length > 1
              ? 'carousel'
              : allVideos
                ? 'reel'
                : 'feed'
            : platform === 'facebook'
              ? getDefaultFacebookFormat(mediaUrls)
              : 'video';
        setDestinations((dests) => {
          const existing = dests.find((d) => d.platform === platform);
          if (existing && existing.accountId) return dests;
          return [
            ...dests.filter((d) => d.platform !== platform),
            {
              platform,
              accountId: existing?.accountId || firstAcc?.id || '',
              format: existing?.format || defaultFormat,
              ...existing,
            },
          ];
        });
      } else {
        if (previewPlatform === platform && next.length > 0) {
          setPreviewPlatform(next[0]);
        }
        if (activeCaptionTab === platform) {
          setActiveCaptionTab('all');
        }
      }

      return next;
    });
  };

  const handleFileChange = async (files: FileList | null) => {
    if (!files?.length) return;

    const selectedFiles = Array.from(files);
    if (mediaUrls.length + selectedFiles.length > MAX_FILES) {
      setErrorMessage(`Você pode anexar até ${MAX_FILES} arquivos por post.`);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const totalBytes = selectedFiles.reduce(
      (total, file) => total + file.size,
      0,
    );
    if (totalBytes > MAX_TOTAL_UPLOAD_BYTES) {
      setErrorMessage('O tamanho total dos arquivos deve ser até 95 MB.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setIsUploading(true);
    setErrorMessage('');
    setVideoDurationSeconds(null);
    try {
      const formData = new FormData();
      selectedFiles.forEach((file) => formData.append('files', file));

      const result = await uploadMediaFiles(formData);
      if (result.success && result.urls) {
        setMediaUrls((current) => {
          const combined = [...current, ...result.urls];
          const nextUrls = [...new Set(combined)].slice(0, MAX_FILES);
          // Smart format adjustment for Instagram based on uploaded media
          setDestinations((dests) =>
            dests.map((d) => {
              if (
                d.platform === 'facebook' &&
                !d.mediaUrls?.length &&
                d.format === 'feed' &&
                nextUrls.length === 1 &&
                /\.mp4$/i.test(nextUrls[0])
              ) {
                return { ...d, format: 'video' };
              }
              if (d.platform !== 'instagram' || d.mediaUrls?.length) return d;
              if (nextUrls.length > 1 && d.format !== 'carousel') {
                return { ...d, format: 'carousel' };
              }
              if (
                nextUrls.length === 1 &&
                isVideoMediaUrl(nextUrls[0]) &&
                d.format === 'feed'
              ) {
                return { ...d, format: 'reel' };
              }
              return d;
            }),
          );
          return nextUrls;
        });
      } else {
        setErrorMessage(
          result.error ?? 'Não foi possível enviar os arquivos.',
        );
      }
    } catch (error) {
      console.error('Erro ao enviar mídia:', error);
      setErrorMessage('Não foi possível enviar a mídia. Tente novamente.');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const executeSave = async (asDraft: boolean, publishNow: boolean, at: number) => {
    setConfirmScheduleModal(null);
    setConfirming(null);
    setPendingAction(asDraft ? 'draft' : 'schedule');
    setErrorMessage('');
    try {
      // An autosave still on its way must not land after this and undo the schedule.
      const id = await autosave.hold();
      const input = asDraft
        ? draftInput
        : {
            ...draftInput,
            suggestedFor: null,
            destinations: publishNow ? plannedDestinations.map((d) => ({ ...d, scheduledFor: undefined })) : plannedDestinations,
            scheduledFor: publishNow ? new Date(at + 5_000).toISOString() : zonedDateTimeToIso(scheduledDate, time, timeZone),
          };
      const result = id
        ? await updateScheduledPost(id, input, asDraft, publishNow)
        : await createScheduledPost(input, asDraft, publishNow);

      if (!result.success) {
        setErrorMessage(result.error);
        autosave.resume();
        return;
      }

      closeModal();
      router.refresh();
    } catch (error) {
      console.error('Erro ao salvar agendamento:', error);
      autosave.resume();
      setErrorMessage(
        'Não foi possível salvar. Verifique sua conexão e tente novamente.',
      );
    } finally {
      setPendingAction(null);
    }
  };

  const handleDelete = async () => {
    setConfirming(null);
    setPendingAction('delete');
    setErrorMessage('');
    try {
      const id = await autosave.hold();
      if (!id) return closeModal();
      const result = await deleteScheduledPost(id);
      if (!result.success) {
        autosave.resume();
        setErrorMessage(result.error);
        return;
      }
      closeModal();
      router.refresh();
    } catch (error) {
      autosave.resume();
      console.error('Erro ao excluir agendamento:', error);
      setErrorMessage(
        'Não foi possível excluir o agendamento. Tente novamente.',
      );
    } finally {
      setPendingAction(null);
    }
  };

  const handleDuplicate = async () => {
    if (!selectedPost) return;

    setPendingAction('duplicate');
    setErrorMessage('');
    try {
      if (unsaved && !(await autosave.flush())) {
        setErrorMessage('Salve as alterações antes de duplicar.');
        return;
      }
      const result = await duplicatePostAsDraft(selectedPost._id, timeZone);
      if (!result.success) {
        setErrorMessage(result.error);
        return;
      }

      openModal(new Date(), result.post);
      router.refresh();
    } catch (error) {
      console.error('Erro ao duplicar post:', error);
      setErrorMessage('Não foi possível duplicar o post. Tente novamente.');
    } finally {
      setPendingAction(null);
    }
  };

  const handleRetry = async () => {
    if (!selectedPost) return;
    setConfirming(null);
    setPendingAction('retry');
    setErrorMessage('');
    try {
      const result = await retryFailedPost(selectedPost._id);
      if (!result.success) {
        setErrorMessage(result.error);
        return;
      }

      closeModal();
      router.refresh();
    } catch (error) {
      console.error('Erro ao tentar novamente a publicação:', error);
      setErrorMessage('Não foi possível tentar novamente. Tente outra vez.');
    } finally {
      setPendingAction(null);
    }
  };

  const cyclePreviewPlatform = (direction: -1 | 1) => {
    const pool = selectedPlatforms.length > 0 ? selectedPlatforms : platforms.map((p) => p.id);
    const idx = pool.indexOf(previewPlatform);
    const nextIdx = (idx + direction + pool.length) % pool.length;
    setPreviewPlatform(pool[nextIdx]);
    setPreviewMediaIndex(0);
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="post-modal-title"
      aria-modal="true"
      onCancel={(event) => {
        // Prevent Esc from closing immediately and losing user data
        event.preventDefault();
        void handleRequestClose();
      }}
      className="studio-dialog fixed inset-0 z-50 m-0 flex h-full max-h-none w-full max-w-none items-center justify-center bg-black/65 text-foreground backdrop-blur-md sm:p-4"
    >
      <section className="relative flex h-dvh w-full max-w-[1400px] flex-col overflow-hidden border-line sm:h-[95dvh] sm:rounded-2xl sm:border bg-surface shadow-2xl shadow-black/70">
        {/* Top Header */}
        <header className="flex shrink-0 items-center justify-between border-b border-line bg-surface px-5 py-3.5 sm:px-7">
          <div className="min-w-0">
            <h2 id="post-modal-title" className="text-lg font-semibold text-heading">
              {selectedPost ? 'Editar publicação' : 'Nova publicação'}
            </h2>
            {!lockedPost && <SaveStatus status={autosave.status} autosaves={canAutosave} pending={unsaved && hasContent} unsaved={unsaved}/>}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleRequestClose()}
              disabled={isBusy || isUploading}
              aria-label="Fechar"
              className="icon-button"
            >
              <X size={18} />
            </button>
          </div>
        </header>

        {/* Status Banners (if editing an existing post with errors/history) */}
        {(selectedPost?.errorLog ||
          lockedPost ||
          selectedPost?.platformStatuses?.length) && (
          <div className="shrink-0 space-y-2 border-b border-line bg-background px-5 py-3 sm:px-7">
            {selectedPost?.errorLog && (
              <div
                role="alert"
                className="rounded-xl border border-rose-400/20 bg-rose-400/[0.06] p-3 text-xs leading-5 text-negative"
              >
                {selectedPost.publishMayHaveSucceeded && (
                  <strong className="font-semibold">Resultado incerto: </strong>
                )}
                {selectedPost.errorLog}
              </div>
            )}
            {lockedPost && (
              <div className="flex items-center gap-2 rounded-xl border border-amber-300/15 bg-amber-300/[0.05] p-2.5 text-xs text-warning">
                <AlertCircle size={15} className="shrink-0 text-warning" />
                {selectedPost?.publishMayHaveSucceeded
                  ? 'Uma rede pode ter publicado este post. Ele está bloqueado para evitar duplicidade.'
                  : 'Publicações em andamento ou já publicadas não podem ser alteradas.'}
              </div>
            )}
            {selectedPost?.platformStatuses?.length ? (
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="font-semibold text-foreground">
                  Status por canal:
                </span>
                {selectedPost.platformStatuses.map((result) => (
                  <span
                    key={result.platform}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-raised px-2.5 py-1"
                  >
                    <strong className="capitalize text-heading">
                      {result.platform}:
                    </strong>{' '}
                    <span>
                      {result.mayHaveSucceeded
                        ? 'Incerto'
                        : {
                            published: 'Publicado',
                            failed: 'Falha',
                            uploading: 'Enviando',
                            processing: 'Processando',
                          }[result.state]}
                    </span>
                    {result.state === 'published' &&
                      result.platform === 'youtube' &&
                      result.externalId && (
                        <a
                          className="ml-1 text-brand-300 underline"
                          target="_blank"
                          rel="noopener noreferrer"
                          href={`https://www.youtube.com/watch?v=${encodeURIComponent(result.externalId)}`}
                        >
                          Ver vídeo
                        </a>
                      )}
                  </span>
                ))}
                {selectedPost?.history?.length ? (
                  <details className="text-xs text-muted">
                    <summary className="cursor-pointer hover:text-foreground">
                      Histórico ({selectedPost.history.length})
                    </summary>
                    <ol className="mt-1 space-y-0.5 rounded-lg border border-line bg-surface p-2">
                      {selectedPost.history.map((h, i) => (
                        <li key={i} className="text-xs">
                          {h.at} — {historyEventLabel(h.event)}{' '}
                          {h.states
                            ?.map((s) => `${s.platform}: ${s.state}`)
                            .join(', ')}
                        </li>
                      ))}
                    </ol>
                  </details>
                ) : null}
              </div>
            ) : null}
          </div>
        )}

        {/* Main 3-Column mLabs-style Studio Workspace */}
        <fieldset
          disabled={lockedPost || isBusy || isUploading}
          onChangeCapture={() => setTouched(true)}
          onClickCapture={() => setTouched(true)}
          onDropCapture={() => setTouched(true)}
          className="custom-scrollbar flex-1 overflow-y-auto"
        >
          <div className="studio-layout">
            <section className="studio-targets">
            <h3><Send size={16} aria-hidden="true"/> Onde publicar?</h3>
              <div data-field="networks">
                <p className="studio-label mb-2.5">Redes sociais</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {platforms.map(({ id, label, Icon, activeClass, badgeClass }) => {
                    const isSelected = selectedPlatforms.includes(id);
                    return (
                      <button
                        type="button"
                        key={id}
                        aria-pressed={isSelected}
                        onClick={() => togglePlatform(id)}
                        className={`flex flex-col items-center justify-center gap-1.5 rounded-xl border p-3 text-xs font-medium transition ${
                          isSelected
                            ? activeClass
                            : 'border-line bg-background text-muted hover:border-line hover:text-foreground'
                        }`}
                      >
                        <span
                          className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
                            isSelected
                              ? badgeClass
                              : 'bg-raised text-muted'
                          }`}
                        >
                          <Icon size={16} />
                        </span>
                        <span className="flex items-center gap-1">
                          {label}
                          {isSelected && (issues.some((issue) => issue.platform === id)
                            ? <AlertCircle size={13} className="text-warning" role="img" aria-label="Precisa de ajuste"/>
                            : <Check size={13} aria-hidden="true"/>)}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <FieldIssues issues={issues} field="networks"/>

                {/* Format selector row for selected platforms (e.g. Feed / Reels / Carrossel / Story) */}
                {selectedPlatforms.length > 0 && (
                  <div data-field="format" className="mt-3 space-y-2 rounded-xl border border-line bg-background p-3">
                    {selectedPlatforms.map((platform) => {
                      const meta = platforms.find((p) => p.id === platform)!;
                      const dest = destinations.find(
                        (d) => d.platform === platform,
                      );
                      const currentFormat =
                        dest?.format ??
                        (platform === 'facebook'
                          ? getDefaultFacebookFormat(mediaUrls)
                          : platform === 'instagram'
                            ? 'feed'
                            : 'video');
                      const formats = POST_FORMATS[platform];
                      return (
                        <div
                          key={platform}
                          className="flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <span className="font-medium text-foreground">
                            Formato {meta.label}:
                          </span>
                          <div className="flex flex-wrap gap-1">
                            {formats.map((f) => (
                              <button
                                key={f.value}
                                type="button"
                                aria-pressed={currentFormat === f.value}
                                onClick={() =>
                                  updateDestination(platform, {
                                    format: f.value,
                                  })
                                }
                                className={`min-h-9 rounded-lg px-3 py-1 text-[13px] font-medium transition ${
                                  currentFormat === f.value
                                    ? 'bg-brand-500 text-white'
                                    : 'bg-raised text-muted hover:text-foreground'
                                }`}
                              >
                                {f.value === 'feed'
                                  ? 'Feed'
                                  : f.value === 'reel'
                                    ? 'Reels'
                                    : f.value === 'carousel'
                                      ? 'Carrossel'
                                      : f.value === 'story'
                                        ? 'Story'
                                        : 'Vídeo'}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                    {destinations.find((d) => d.platform === 'instagram')
                      ?.format === 'story' && (
                      <p className="text-xs text-warning">
                        Story aceita 1 foto ou vídeo e não exibe legenda de
                        texto.
                      </p>
                    )}
                    <FieldIssues issues={issues} field="format"/>
                  </div>
                )}
              </div>
              <div data-field="account">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="studio-label">
                    Perfis de destino
                  </span>
                  <span className="text-xs text-muted">
                    {accounts.length}{' '}
                    {accounts.length === 1 ? 'conta ativa' : 'contas ativas'}
                  </span>
                </div>

                {accountNotice ? (
                  <div
                    role="status"
                    className="rounded-xl border border-amber-300/15 bg-amber-300/[0.04] p-3 text-xs text-warning"
                  >
                    {accountNotice}
                  </div>
                ) : (
                  <div className="space-y-2 rounded-xl border border-line bg-background p-3">
                    {selectedPlatforms.length === 0 ? (
                      <p className="text-xs text-muted">
                        Selecione uma rede acima para escolher o perfil.
                      </p>
                    ) : (
                      selectedPlatforms.map((platform) => {
                        const meta = platforms.find((p) => p.id === platform)!;
                        const platformAccounts = accounts.filter(
                          (a) => a.platform === platform,
                        );
                        const currentDest = destinations.find(d => d.platform === platform);
                        const profileName = platformAccounts.find(a => a.id === currentDest?.accountId)?.name;
                        return (
                          <div
                            key={platform}
                            className="flex items-center justify-between gap-2 rounded-lg border border-line bg-raised px-3 py-2"
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className={`flex h-6 w-6 items-center justify-center rounded-full ${meta.badgeClass}`}
                              >
                                {profileName ? <span aria-hidden="true" className="text-xs font-bold">{profileName.replace(/^@/, '').slice(0,2).toLocaleUpperCase('pt-BR')}</span> : <meta.Icon size={13}/>}
                              </span>
                              <span className="text-xs font-medium text-foreground">
                                <meta.Icon size={12} className="inline"/> {meta.label}
                              </span>
                            </div>
                            <select
                              aria-label={`Conta ${platform}`}
                              value={currentDest?.accountId ?? ''}
                              onChange={(e) =>
                                updateDestination(platform, {
                                  accountId: e.target.value,
                                })
                              }
                              className="min-w-0 max-w-[190px] truncate rounded-md border border-line bg-background px-2.5 py-1 text-xs text-foreground outline-none focus:border-brand-400/50"
                            >
                              <option value="">Selecione uma conta</option>
                              {platformAccounts.map((a) => (
                                <option key={a.id} value={a.id}>
                                  {a.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
                <FieldIssues issues={issues} field="account"/>
              </div>
            </section>
            <section className="studio-content">
            <h3><FileText size={16} aria-hidden="true"/> O que publicar?</h3>
              <div data-field="caption" className="flex flex-1 flex-col">
                <div className="mb-2 flex items-center justify-between">
                  <label
                    htmlFor="post-caption"
                    className="studio-label"
                  >
                    Legenda
                  </label>
                  {activeCaptionTab !== 'all' && (
                    <button
                      type="button"
                      onClick={() => {
                        if (activeCaptionTab === 'tiktok') {
                          setTikTokTitle(caption);
                        } else {
                          updateDestination(activeCaptionTab, { caption });
                        }
                      }}
                      className="text-xs font-medium text-brand-300 hover:text-brand-200"
                    >
                      Copiar texto da aba &ldquo;Todos&rdquo;
                    </button>
                  )}
                </div>

                {/* Channel Tabs (Todos + selected channels) */}
                <div className="flex items-center gap-1 border-b border-line pb-2">
                  <button
                    type="button"
                    onClick={() => setActiveCaptionTab('all')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      activeCaptionTab === 'all'
                        ? 'border-b-2 border-amber-400 bg-raised text-heading'
                        : 'text-muted hover:bg-raised hover:text-foreground'
                    }`}
                  >
                    Todos
                  </button>
                  {selectedPlatforms.map((platform) => {
                    const meta = platforms.find((p) => p.id === platform)!;
                    const hasCustom =
                      platform === 'tiktok'
                        ? Boolean(tiktokTitle.trim())
                        : Boolean(
                            destinations
                              .find((d) => d.platform === platform)
                              ?.caption?.trim(),
                          );
                    return (
                      <button
                        type="button"
                        key={platform}
                        onClick={() => {
                          setActiveCaptionTab(platform);
                          setPreviewPlatform(platform);
                        }}
                        aria-pressed={activeCaptionTab === platform}
                        aria-label={`Texto só do ${meta.label}`}
                        title={`Texto só do ${meta.label}`}
                        className={`relative flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                          activeCaptionTab === platform
                            ? 'border-b-2 border-amber-400 bg-raised text-heading'
                            : 'text-muted hover:bg-raised hover:text-foreground'
                        }`}
                      >
                        <span
                          className={`flex h-5 w-5 items-center justify-center rounded-full ${meta.badgeClass}`}
                        >
                          <meta.Icon size={11} />
                        </span>
                        {hasCustom && (
                          <span
                            className="h-1.5 w-1.5 rounded-full bg-amber-400"
                            title="Texto personalizado ativo"
                          />
                        )}
                        {issues.some((issue) => issue.field === 'caption' && issue.platform === platform) && <AlertCircle size={13} className="text-warning" aria-hidden="true"/>}
                      </button>
                    );
                  })}
                </div>

                {/* Editor Box */}
                <div className="mt-2 flex flex-1 flex-col overflow-hidden rounded-xl border border-line bg-background focus-within:border-brand-400/50">
                  {activeCaptionTab === 'all' ? (
                    <textarea
                      id="post-caption"
                      value={caption}
                      readOnly={isWriting}
                      aria-invalid={has('caption')}
                      aria-describedby={has('caption') && 'caption-issues'}
                      maxLength={MAX_CAPTION_LENGTH}
                      onChange={(event) => setCaption(event.target.value)}
                      placeholder="Digite o texto principal do seu post (será usado em todas as redes selecionadas)..."
                      rows={9}
                      className="w-full flex-1 resize-none bg-transparent p-3.5 text-sm leading-6 text-foreground outline-none placeholder:text-muted"
                    />
                  ) : activeCaptionTab === 'tiktok' ? (
                    <textarea
                      id="tiktok-title"
                      aria-label="Texto tiktok"
                      value={tiktokTitle}
                      readOnly={isWriting}
                      aria-invalid={has('caption')}
                      aria-describedby={has('caption') && 'caption-issues'}
                      maxLength={2200}
                      onChange={(event) => setTikTokTitle(event.target.value)}
                      placeholder={`Texto específico para o TikTok (em branco, usa o texto da aba "Todos")...`}
                      rows={9}
                      className="w-full flex-1 resize-none bg-transparent p-3.5 text-sm leading-6 text-foreground outline-none placeholder:text-muted"
                    />
                  ) : (
                    <textarea
                      aria-label={`Texto ${activeCaptionTab}`}
                      value={
                        destinations.find(
                          (d) => d.platform === activeCaptionTab,
                        )?.caption ?? ''
                      }
                      readOnly={isWriting}
                      aria-invalid={has('caption')}
                      aria-describedby={has('caption') && 'caption-issues'}
                      maxLength={MAX_CAPTION_LENGTH}
                      onChange={(event) =>
                        updateDestination(activeCaptionTab, {
                          caption: event.target.value,
                        })
                      }
                      placeholder={`Texto específico para ${
                        platforms.find((p) => p.id === activeCaptionTab)?.label
                      } (em branco, usa o texto da aba "Todos")...`}
                      rows={9}
                      className="w-full flex-1 resize-none bg-transparent p-3.5 text-sm leading-6 text-foreground outline-none placeholder:text-muted"
                    />
                  )}

                  {/* Bottom Toolbar inside Text Editor (like mLabs) */}
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 whitespace-nowrap border-t border-line bg-raised px-3 py-2 text-xs text-muted">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          if (activeCaptionTab === 'all') {
                            setCaption((c) => `${c}${c.endsWith(' ') || !c ? '' : ' '}#`);
                          } else if (activeCaptionTab === 'tiktok') {
                            setTikTokTitle((c) => `${c}${c.endsWith(' ') || !c ? '' : ' '}#`);
                          } else {
                            const curr =
                              destinations.find(
                                (d) => d.platform === activeCaptionTab,
                              )?.caption ?? '';
                            updateDestination(activeCaptionTab, {
                              caption: `${curr}${curr.endsWith(' ') || !curr ? '' : ' '}#`,
                            });
                          }
                        }}
                        title="Inserir Hashtag"
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-foreground transition hover:bg-raised"
                      >
                        <Hash size={13} />
                        <span>{hashtagCount} hashtags</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void writeWithAi()}
                        disabled={isWriting || isUploading || isBusy || lockedPost}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-accent transition hover:bg-surface disabled:opacity-60"
                      >
                        {isWriting ? <LoaderCircle size={13} className="animate-spin" aria-hidden="true"/> : <Sparkles size={13} aria-hidden="true"/>}
                        <span>{isWriting ? 'Escrevendo…' : currentTabText.trim() ? 'Melhorar com IA' : 'Escrever com IA'}</span>
                      </button>
                    </div>
                    <div className="flex items-center gap-3">
                      {(selectedPlatforms.includes('instagram') ||
                        activeCaptionTab === 'instagram') && (
                        <span
                          className={
                            (currentTabText || caption).length >
                            INSTAGRAM_CAPTION_LIMIT
                              ? 'font-semibold text-negative'
                              : 'text-muted'
                          }
                        >
                          IG: {(currentTabText || caption).length}/
                          {INSTAGRAM_CAPTION_LIMIT}
                        </span>
                      )}
                      <span>
                        {(currentTabText || caption).length}/{MAX_CAPTION_LENGTH}
                      </span>
                    </div>
                  </div>
                </div>
                <FieldIssues id="caption-issues" issues={issues} field="caption"/>
                <p role="status" className={writingError.text ? 'mt-2 text-xs text-negative' : 'mt-2 text-xs text-muted empty:hidden'}>
                  {writingError.text ? <>{writingError.text}{writingError.automation && <> <Link href="/settings/automation" target="_blank" className="font-semibold underline">Abrir Automação</Link></>}</>
                    : replacedText?.tab === activeCaptionTab && replacedText.after === currentTabText ? <>Escrita pela IA. Confira antes de publicar. <button type="button" className="font-semibold text-accent hover:underline" onClick={() => { setTabText(replacedText.tab, replacedText.before); setReplacedText(null); }}>Desfazer</button></>
                      : null}
                </p>
              </div>
              <div data-field="media">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="studio-label">
                    Mídias
                  </span>
                  <span className="text-xs text-muted">
                    {imageCount} {imageCount === 1 ? 'imagem' : 'imagens'} e{' '}
                    {videoCount} {videoCount === 1 ? 'vídeo' : 'vídeos'}
                  </span>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm"
                  className="hidden"
                  onChange={(event) => void handleFileChange(event.target.files)}
                />

                {mediaUrls.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault();
                      if (!isUploading && !lockedPost && !isBusy) {
                        void handleFileChange(event.dataTransfer.files);
                      }
                    }}
                    disabled={isUploading || lockedPost || isBusy}
                    className="flex min-h-[116px] w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line bg-background p-4 text-center transition hover:border-brand-400/50 hover:bg-brand-400/[0.03] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isUploading ? (
                      <LoaderCircle
                        size={22}
                        className="animate-spin text-brand-300"
                      />
                    ) : (
                      <ImagePlus size={22} className="text-muted" />
                    )}
                    <span className="text-xs font-medium text-foreground">
                      {isUploading
                        ? 'Enviando arquivos...'
                        : 'Clique para enviar ou clique e arraste'}
                    </span>
                    <span className="text-xs text-muted">
                      Envie imagens (JPG, PNG, WEBP) ou vídeos (MP4, MOV) · até
                      95 MB
                    </span>
                  </button>
                ) : (
                  <div
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault();
                      if (!isUploading && !lockedPost && !isBusy) {
                        void handleFileChange(event.dataTransfer.files);
                      }
                    }}
                    className="grid grid-cols-3 gap-2.5 rounded-xl border border-line bg-background p-3"
                  >
                    {mediaUrls.map((url, index) => {
                      const isVideo = isVideoMediaUrl(url);
                      return (
                        <div
                          key={`${url}-${index}`}
                          onClick={() => setPreviewMediaIndex(index)}
                          className={`group relative aspect-square cursor-pointer overflow-hidden rounded-lg border bg-background ${
                            previewMediaIndex === index
                              ? 'border-brand-400 ring-2 ring-brand-400/20'
                              : 'border-line'
                          }`}
                        >
                          {isVideo ? (
                            <video
                              src={url}
                              aria-label="Prévia do vídeo anexado"
                              className="h-full w-full object-cover"
                              muted
                              playsInline
                              preload="metadata"
                            />
                          ) : (
                            <Image
                              src={url}
                              alt="Prévia da imagem anexada"
                              fill
                              sizes="120px"
                              unoptimized
                              className="object-cover"
                            />
                          )}
                          {isVideo && (
                            <span className="absolute bottom-1 left-1 rounded bg-black/75 p-1 text-white">
                              <Film size={12} />
                            </span>
                          )}
                          {!lockedPost && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setVideoDurationSeconds(null);
                                setMediaUrls((current) =>
                                  current.filter((_, i) => i !== index),
                                );
                                setPreviewMediaIndex(0);
                              }}
                              aria-label="Remover mídia"
                              className="absolute right-1 top-1 rounded-md bg-black/75 p-1.5 text-white transition hover:bg-rose-500"
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      );
                    })}

                    {/* mLabs-style "+ Adicionar" tile */}
                    {!lockedPost && mediaUrls.length < MAX_FILES && (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={isUploading}
                        className="flex aspect-square flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line bg-raised text-xs font-medium text-brand-300 transition hover:border-brand-400/50 hover:bg-brand-400/[0.05]"
                      >
                        {isUploading ? (
                          <LoaderCircle size={18} className="animate-spin" />
                        ) : (
                          <Plus size={18} />
                        )}
                        <span>Adicionar</span>
                      </button>
                    )}
                  </div>
                )}
                <FieldIssues issues={issues} field="media"/>
              </div>
              <div className="lg:hidden"><button type="button" className="dashboard-link" aria-expanded={mobilePreview} aria-controls="studio-preview" onClick={() => setMobilePreview(!mobilePreview)}>{mobilePreview ? 'Ocultar prévia' : 'Ver prévia'}</button></div>
            </section>
            <section id="studio-preview" className={`studio-preview ${mobilePreview ? '' : 'hidden lg:block'}`}>
              <div className="flex flex-1 flex-col">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="studio-label">
                    Prévia
                  </span>
                  <div className="flex items-center gap-1 rounded-lg border border-line bg-raised px-1.5 py-1">
                    <button
                      type="button"
                      onClick={() => cyclePreviewPlatform(-1)}
                      aria-label="Canal anterior"
                      className="rounded p-0.5 text-muted hover:bg-raised hover:text-heading"
                    >
                      <ChevronLeft size={14} />
                    </button>
                    <span className="min-w-[90px] text-center text-xs font-medium text-foreground">
                      {previewPlatformDetails.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => cyclePreviewPlatform(1)}
                      aria-label="Próximo canal"
                      className="rounded p-0.5 text-muted hover:bg-raised hover:text-heading"
                    >
                      <ChevronRight size={14} />
                    </button>
                  </div>
                </div>

                {/* Social Feed Card Simulation */}
            <div className="social-preview mx-auto w-full max-w-[360px] overflow-hidden rounded-2xl border border-slate-200/15 bg-white text-slate-900 shadow-lg">
                  {/* Card Header */}
                  <div className="flex items-center justify-between border-b border-slate-100 px-3.5 py-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${previewPlatformDetails.badgeClass}`}
                      >
                        <previewPlatformDetails.Icon size={15} />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-slate-900">
                          {previewAccountName}
                        </p>
                        <p className="text-xs text-muted">
                          {previewDateTime.date.split('-').reverse().join('/')} às {previewDateTime.time}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Card Media Area */}
                  {previewMediaUrls.length > 0 ? (
                    <div className="relative aspect-[4/5] w-full overflow-hidden bg-slate-950">
                      {(() => {
                        const safeIdx = Math.min(
                          previewMediaIndex,
                          previewMediaUrls.length - 1,
                        );
                        const currentUrl = previewMediaUrls[safeIdx];
                        const isVideo = isVideoMediaUrl(currentUrl);
                        return isVideo ? (
                          <video
                            key={currentUrl}
                            src={currentUrl}
                            controls
                            muted
                            playsInline
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <Image
                            key={currentUrl}
                            src={currentUrl}
                            alt="Prévia da publicação"
                            fill
                            sizes="360px"
                            unoptimized
                            className="object-cover"
                          />
                        );
                      })()}

                      {previewMediaUrls.length > 1 && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewMediaIndex(
                                (i) =>
                                  (i - 1 + previewMediaUrls.length) %
                                  previewMediaUrls.length,
                              )
                            }
                            className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/60 p-1.5 text-white hover:bg-black/80"
                          >
                            <ChevronLeft size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewMediaIndex(
                                (i) => (i + 1) % previewMediaUrls.length,
                              )
                            }
                            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/60 p-1.5 text-white hover:bg-black/80"
                          >
                            <ChevronRight size={16} />
                          </button>
                          <span className="absolute right-2.5 top-2.5 rounded-full bg-black/70 px-2 py-0.5 text-xs font-semibold text-white">
                            {Math.min(
                              previewMediaIndex + 1,
                              previewMediaUrls.length,
                            )}
                            /{previewMediaUrls.length}
                          </span>
                        </>
                      )}
                    </div>
                  ) : (
                    <div className="flex aspect-[4/3] flex-col items-center justify-center gap-2 bg-slate-100 px-6 text-center text-xs text-muted">
                      <ImagePlus size={24} className="text-muted" />
                      <span>
                        Aguardando conteúdo. Informe os canais e as mídias
                        desejadas para visualização.
                      </span>
                    </div>
                  )}

                  {/* Social Action Icons Row */}
                  <div className="flex items-center justify-between border-b border-slate-100 px-3.5 py-2.5 text-slate-700">
                    <div className="flex items-center gap-3.5">
                      <Heart size={18} />
                      <MessageCircle size={18} />
                      <Send size={18} />
                    </div>
                    <Bookmark size={18} />
                  </div>

                  {/* Card Caption */}
                  <div className="max-h-36 overflow-y-auto px-3.5 py-2.5">
                    <p className="whitespace-pre-wrap break-words text-xs leading-5 text-slate-800">
                      {previewDest?.format === 'story'
                        ? 'Story: texto incorporado na própria mídia'
                        : previewPlatform === 'youtube' && previewDest?.youtube
                          ? `${previewDest.youtube.title}\n${previewDest.youtube.description}`
                          : previewPlatform === 'tiktok' && tiktokTitle.trim()
                            ? tiktokTitle
                            : previewDest?.caption ||
                              caption ||
                              'A legenda da sua publicação aparecerá aqui...'}
                    </p>
                  </div>
                </div>
              </div>
            </section>
            <section className="studio-schedule">
            <h3><CalendarIcon size={16} aria-hidden="true"/> Quando publicar?</h3>
              <div data-field="schedule">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="studio-label">
                    Data, horário e fuso
                  </span>
                  <select
                    value={timeZone}
                    onChange={(event) => setTimeZone(event.target.value)}
                    aria-label="Fuso horário"
                    className="rounded-lg border border-line bg-background px-2 py-1 text-xs text-foreground outline-none focus:border-brand-400/50"
                  >
                    {timeZoneOptions.map((zone) => (
                      <option key={zone} value={zone}>
                        {zone}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Unified Schedule Box (mLabs style with channel icons + Date + Time) */}
                <div className="rounded-xl border border-amber-400/25 bg-amber-400/[0.03] p-3.5">
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="text-xs font-medium text-warning/90">
                      {useCustomSchedulePerNetwork
                        ? 'Horário base padrão'
                        : 'Mesma data e horário para todas as redes'}
                    </span>
                    <div className="flex items-center gap-1">
                      {selectedPlatforms.length > 0 ? (
                        selectedPlatforms.map((platform) => {
                          const meta = platforms.find(
                            (p) => p.id === platform,
                          )!;
                          return (
                            <span
                              key={platform}
                              className={`flex h-5 w-5 items-center justify-center rounded-full ${meta.badgeClass}`}
                              title={meta.label}
                            >
                              <meta.Icon size={11} />
                            </span>
                          );
                        })
                      ) : (
                        <span className="text-xs text-muted">
                          Nenhum canal selecionado
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="space-y-1">
                      <span className="flex items-center gap-1 text-xs text-muted">
                        <CalendarIcon size={12} /> Data
                      </span>
                      <input
                        type="date"
                        value={scheduledDate}
                        min={minDateValue}
                        aria-invalid={has('schedule')}
                        aria-describedby={has('schedule') && 'schedule-issues'}
                        onChange={(event) => {
                          const nextDate = event.target.value;
                          setScheduledDate(nextDate);
                          if (!useCustomSchedulePerNetwork) {
                            setDestinations((current) =>
                              current.map((d) => ({
                                ...d,
                                scheduledFor: undefined,
                              })),
                            );
                          }
                        }}
                        className="w-full rounded-lg border border-line bg-background px-3 py-2 text-xs font-medium text-foreground outline-none focus:border-brand-400/50"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="flex items-center gap-1 text-xs text-muted">
                        <Clock3 size={12} /> Horário
                      </span>
                      <input
                        type="time"
                        value={time}
                        onChange={(event) => {
                          const nextTime = event.target.value;
                          setTime(nextTime);
                          if (!useCustomSchedulePerNetwork) {
                            setDestinations((current) =>
                              current.map((d) => ({
                                ...d,
                                scheduledFor: undefined,
                              })),
                            );
                          }
                        }}
                        className="w-full rounded-lg border border-line bg-background px-3 py-2 text-xs font-medium text-foreground outline-none focus:border-brand-400/50"
                      />
                    </label>
                  </div>
                </div>

                <FieldIssues id="schedule-issues" issues={issues} field="schedule"/>
                <div className="mt-2.5 text-xs">
                  <button type="button" disabled={queueStatus.busy || isBusy || lockedPost} onClick={() => void fillNextQueueSlot()} className="inline-flex items-center gap-1.5 font-medium text-accent hover:underline disabled:opacity-60">
                    {queueStatus.busy ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true"/> : <ListPlus size={14} aria-hidden="true"/>}
                    Usar o próximo horário livre da fila
                  </button>
                  <p role="status" className="mt-1 text-negative empty:hidden">{queueStatus.error && <>{queueStatus.error} <Link href="/settings/automation" target="_blank" className="font-semibold underline">Abrir Automação</Link></>}</p>
                </div>

                {/* Toggle for per-network custom date/time (like mLabs "⊕ Incluir mais dias e horários") */}
                {selectedPlatforms.length > 1 && (
                  <div className="mt-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setUseCustomSchedulePerNetwork((prev) => {
                          const next = !prev;
                          if (!next) {
                            // Clear custom schedules so all networks use the unified date/time
                            setDestinations((current) =>
                              current.map((d) => ({
                                ...d,
                                scheduledFor: undefined,
                              })),
                            );
                          }
                          return next;
                        });
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-300 underline-offset-4 hover:text-brand-200 hover:underline"
                    >
                      <Plus size={14} />
                      {useCustomSchedulePerNetwork
                        ? 'Usar a mesma data e horário para todas as redes'
                        : 'Personalizar datas e horários diferentes por rede'}
                    </button>

                    {useCustomSchedulePerNetwork && (
                      <div className="mt-2.5 space-y-2 rounded-xl border border-line bg-background p-3">
                        {selectedPlatforms.map((platform) => {
                          const meta = platforms.find(
                            (p) => p.id === platform,
                          )!;
                          const d = destinations.find(
                            (item) => item.platform === platform,
                          );
                          const currentVal = d?.scheduledFor
                            ? (() => {
                                const v = getDateTimeInputValues(
                                  d.scheduledFor,
                                  timeZone,
                                );
                                return `${v.date}T${v.time}`;
                              })()
                            : `${scheduledDate}T${time}`;
                          return (
                            <div
                              key={platform}
                              className="flex items-center justify-between gap-2 text-xs"
                            >
                              <span className="flex items-center gap-1.5 font-medium text-foreground">
                                <span
                                  className={`flex h-5 w-5 items-center justify-center rounded-full ${meta.badgeClass}`}
                                >
                                  <meta.Icon size={11} />
                                </span>
                                {meta.label}
                              </span>
                              <input
                                type="datetime-local"
                                aria-label={`Horário ${platform}`}
                                value={currentVal}
                                onChange={(e) => {
                                  const [dDate, dTime] =
                                    e.target.value.split('T');
                                  const iso =
                                    dDate && dTime
                                      ? zonedDateTimeToIso(
                                          dDate,
                                          dTime,
                                          timeZone,
                                        )
                                      : null;
                                  updateDestination(platform, {
                                    scheduledFor: iso ?? undefined,
                                  });
                                }}
                                className="rounded-lg border border-line bg-raised px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-brand-400/50"
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
              {(hasTikTokSelected || selectedPlatforms.includes('youtube')) && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowAdvancedSettings((v) => !v)}
                  className={`flex w-full items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-semibold transition ${
                    showAdvancedSettings ||
                    hasTikTokSelected ||
                    selectedPlatforms.includes('youtube')
                      ? 'border-amber-400/40 bg-amber-400/10 text-warning'
                      : 'border-line bg-raised text-foreground hover:border-line'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Settings2 size={15} />
                    Opções da rede
                  </span>
                  <span className="text-xs opacity-80">
                    {showAdvancedSettings ? 'Ocultar' : 'Abrir'}
                  </span>
                </button>

                {/* Auto-show advanced settings when TikTok or YouTube is selected, or when toggled */}
                {(showAdvancedSettings) && (
                  <div className="mt-3 space-y-4">
                    {/* TikTok settings */}
                    {hasTikTokSelected && (
                      <section data-field="options-tiktok" className="space-y-3 rounded-xl border border-cyan-300/20 bg-cyan-300/[0.03] p-3.5">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-semibold text-accent">
                            Opções obrigatórias do TikTok
                          </h3>
                          {tiktokCreatorInfo && (
                            <span className="text-xs text-muted">
                              @{tiktokCreatorInfo.creatorNickname} · máx.{' '}
                              {tiktokCreatorInfo.maxVideoPostDurationSeconds}s
                            </span>
                          )}
                        </div>

                        {!tiktokCreatorInfo && !tiktokCreatorInfoError && tiktokAccountId && !attempted && (
                          <p className="text-xs text-muted">
                            Consultando permissões da conta TikTok...
                          </p>
                        )}
                        <FieldIssues issues={issues} field="options" platform="tiktok"/>

                        {!tiktokPublicPostingAllowed && tiktokCreatorInfo && (
                          <p className="rounded-lg border border-amber-300/15 bg-amber-300/[0.05] p-2 text-xs leading-4 text-warning/90">
                            Modo Sandbox / Não auditado: o TikTok exige
                            visibilidade &ldquo;Somente você (Privado)&rdquo;.
                          </p>
                        )}

                        <div>
                          <label
                            htmlFor="tiktok-privacy"
                            className="mb-1 block text-xs font-medium text-foreground"
                          >
                            Quem pode assistir?{' '}
                            <span className="text-negative">*</span>
                          </label>
                          <select
                            id="tiktok-privacy"
                            value={tiktokPrivacyLevel}
                            onChange={(event) =>
                              setTikTokPrivacyLevel(
                                event.target.value as TikTokPrivacyLevel | '',
                              )
                            }
                            disabled={!tiktokCreatorInfo}
                            className="h-9 w-full rounded-lg border border-line bg-raised px-2.5 text-xs text-foreground outline-none focus:border-cyan-300/40 disabled:opacity-50"
                          >
                            <option value="">Escolha uma opção...</option>
                            {tiktokCreatorInfo?.privacyLevelOptions
                              .filter(
                                (value): value is TikTokPrivacyLevel =>
                                  Object.prototype.hasOwnProperty.call(
                                    TIKTOK_PRIVACY_LABELS,
                                    value,
                                  ),
                              )
                              .map((value) => (
                                <option
                                  key={value}
                                  value={value}
                                  disabled={
                                    (!tiktokPublicPostingAllowed &&
                                      value !== 'SELF_ONLY') ||
                                    (tiktokBrandContent &&
                                      value === 'SELF_ONLY')
                                  }
                                >
                                  {TIKTOK_PRIVACY_LABELS[value]}
                                </option>
                              ))}
                          </select>
                          <FieldIssues issues={issues} field="options" target="tiktok-privacy"/>
                        </div>

                        <div className="flex flex-wrap gap-3 pt-1">
                          {[
                            {
                              id: 'tiktok-comments',
                              label: 'Comentários',
                              checked: tiktokAllowComments,
                              setChecked: setTikTokAllowComments,
                              disabled:
                                tiktokCreatorInfo?.commentDisabled ?? true,
                            },
                            {
                              id: 'tiktok-duet',
                              label: 'Dueto',
                              checked: tiktokAllowDuet,
                              setChecked: setTikTokAllowDuet,
                              disabled: tiktokCreatorInfo?.duetDisabled ?? true,
                            },
                            {
                              id: 'tiktok-stitch',
                              label: 'Stitch',
                              checked: tiktokAllowStitch,
                              setChecked: setTikTokAllowStitch,
                              disabled:
                                tiktokCreatorInfo?.stitchDisabled ?? true,
                            },
                          ].map((item) => (
                            <label
                              key={item.id}
                              htmlFor={item.id}
                              className="flex items-center gap-1.5 text-xs text-foreground"
                            >
                              <input
                                id={item.id}
                                type="checkbox"
                                checked={item.checked}
                                disabled={!tiktokCreatorInfo || item.disabled}
                                onChange={(event) =>
                                  item.setChecked(event.target.checked)
                                }
                                className="accent-cyan-300"
                              />
                              {item.label}
                            </label>
                          ))}
                        </div>

                        <div className="space-y-1.5 border-t border-line pt-2">
                          <label
                            htmlFor="tiktok-commercial-content"
                            className="flex items-start gap-2 text-xs text-foreground"
                          >
                            <input
                              id="tiktok-commercial-content"
                              type="checkbox"
                              checked={tiktokCommercialContent}
                              onChange={(event) => {
                                const checked = event.target.checked;
                                setTikTokCommercialContent(checked);
                                if (!checked) {
                                  setTikTokBrandOrganic(false);
                                  setTikTokBrandContent(false);
                                }
                              }}
                              className="mt-0.5 accent-cyan-300"
                            />
                            Conteúdo promocional ou parceria de marca
                          </label>
                          {tiktokCommercialContent && (
                            <div className="ml-5 space-y-1.5">
                              <label className="flex items-center gap-2 text-xs text-foreground">
                                <input
                                  type="checkbox"
                                  checked={tiktokBrandOrganic}
                                  onChange={(e) =>
                                    setTikTokBrandOrganic(e.target.checked)
                                  }
                                  className="accent-cyan-300"
                                />
                                Minha própria marca
                              </label>
                              <label className="flex items-center gap-2 text-xs text-foreground">
                                <input
                                  type="checkbox"
                                  disabled={tiktokPrivacyLevel === 'SELF_ONLY'}
                                  checked={tiktokBrandContent}
                                  onChange={(e) =>
                                    setTikTokBrandContent(e.target.checked)
                                  }
                                  className="accent-cyan-300"
                                />
                                Marca de terceiros (patrocinado)
                              </label>
                              <FieldIssues issues={issues} field="options" target="tiktok-commercial-content"/>
                            </div>
                          )}
                        </div>

                        <label
                          htmlFor="tiktok-consent"
                          className="flex items-start gap-2 border-t border-line pt-2 text-xs leading-4 text-foreground"
                        >
                          <input
                            id="tiktok-consent"
                            type="checkbox"
                            checked={tiktokConsent}
                            onChange={(event) =>
                              setTikTokConsent(event.target.checked)
                            }
                            className="mt-0.5 accent-cyan-300"
                          />
                          <span>
                            Confirmo os direitos sobre o vídeo e a{' '}
                            <a
                              href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="underline"
                            >
                              Confirmação de Uso de Música do TikTok
                            </a>
                            .
                          </span>
                        </label>
                        <FieldIssues issues={issues} field="options" target="tiktok-consent"/>
                      </section>
                    )}

                    {/* YouTube settings */}
                    {selectedPlatforms.includes('youtube') && (
                      <section data-field="options-youtube" className="space-y-2.5 rounded-xl border border-red-400/20 bg-red-400/[0.03] p-3.5">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-semibold text-negative">
                            Configurações do YouTube
                          </h3>
                          <label className="flex items-center gap-1.5 text-xs text-foreground">
                            <input
                              type="checkbox"
                              checked={Boolean(
                                destinations.find(
                                  (d) => d.platform === 'youtube',
                                )?.youtube,
                              )}
                              onChange={(e) => {
                                const d = destinations.find(
                                  (item) => item.platform === 'youtube',
                                );
                                updateDestination('youtube', {
                                  youtube: e.target.checked
                                    ? {
                                        title:
                                          (d?.caption || caption)
                                            .split('\n')[0]
                                            .slice(0, 100) || 'Novo vídeo',
                                        description: (d?.caption || caption)
                                          .split('\n')
                                          .slice(1)
                                          .join('\n'),
                                        privacyStatus: 'private',
                                        madeForKids: false,
                                        containsSyntheticMedia: false,
                                      }
                                    : undefined,
                                });
                              }}
                            />
                            Personalizar título/visibilidade
                          </label>
                        </div>
                        {destinations.find((d) => d.platform === 'youtube')
                          ?.youtube ? (
                          <div className="space-y-2 text-xs">
                            <input
                              id="youtube-title"
                              aria-label="Título do vídeo no YouTube"
                              aria-invalid={has('options', 'youtube-title')}
                              placeholder="Título do vídeo (máx. 100 caracteres)"
                              maxLength={100}
                              value={
                                destinations.find(
                                  (d) => d.platform === 'youtube',
                                )!.youtube!.title
                              }
                              onChange={(e) => {
                                const yt = destinations.find(
                                  (d) => d.platform === 'youtube',
                                )!.youtube!;
                                updateDestination('youtube', {
                                  youtube: { ...yt, title: e.target.value },
                                });
                              }}
                              className="w-full rounded-lg border border-line bg-raised px-2.5 py-1.5 text-xs text-foreground"
                            />
                            <FieldIssues issues={issues} field="options" target="youtube-title"/>
                            <select
                              aria-label="Visibilidade no YouTube"
                              value={
                                destinations.find(
                                  (d) => d.platform === 'youtube',
                                )!.youtube!.privacyStatus
                              }
                              onChange={(e) => {
                                const yt = destinations.find(
                                  (d) => d.platform === 'youtube',
                                )!.youtube!;
                                updateDestination('youtube', {
                                  youtube: {
                                    ...yt,
                                    privacyStatus: e.target.value as
                                      | 'private'
                                      | 'unlisted'
                                      | 'public',
                                  },
                                });
                              }}
                              className="w-full rounded-lg border border-line bg-raised px-2.5 py-1.5 text-xs text-foreground"
                            >
                              <option value="private">Privado</option>
                              <option value="unlisted">Não listado</option>
                              <option value="public">Público</option>
                            </select>
                            <label className="flex items-center gap-2 text-xs text-foreground">
                              <input
                                type="checkbox"
                                checked={
                                  destinations.find(
                                    (d) => d.platform === 'youtube',
                                  )!.youtube!.madeForKids
                                }
                                onChange={(e) => {
                                  const yt = destinations.find(
                                    (d) => d.platform === 'youtube',
                                  )!.youtube!;
                                  updateDestination('youtube', {
                                    youtube: {
                                      ...yt,
                                      madeForKids: e.target.checked,
                                    },
                                  });
                                }}
                              />
                              Destinado a crianças
                            </label>
                          </div>
                        ) : (
                          <p className="text-xs text-muted">
                            A 1ª linha do texto vira o título do vídeo e a
                            visibilidade padrão é Privado.
                          </p>
                        )}
                      </section>
                    )}
                  </div>
                )}
              </div>
              )}
            </section>
          </div>
        </fieldset>

        {/* Error Alert Banner above Footer */}
        {errorMessage && (
          <div
            role="alert"
            className="mx-5 mb-2 flex shrink-0 items-center gap-2 rounded-xl border border-rose-400/25 bg-rose-500/10 px-4 py-2.5 text-xs text-negative sm:mx-7"
          >
            <AlertCircle size={16} className="shrink-0 text-negative" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Bottom Sticky Action Bar (mLabs style) */}
        <footer className="studio-footer">
          <div className="studio-footer-side">
            {selectedPost ? (
              <>
                {canRetryPost(selectedPost) && (
                  <button
                    type="button"
                    onClick={() => setConfirming('retry')}
                    disabled={isBusy || isUploading}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-brand-400/30 bg-brand-500/10 px-3 text-xs font-medium text-brand-200 transition hover:bg-brand-500/20 disabled:opacity-50"
                  >
                    {pendingAction === 'retry' ? (
                      <LoaderCircle size={14} className="animate-spin" />
                    ) : (
                      <RotateCcw size={14} />
                    )}
                    Tentar novamente
                  </button>
                )}
                {!lockedPost && (
                  <button
                    type="button"
                    onClick={() => setConfirming('delete')}
                    disabled={isBusy || isUploading}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-rose-400/20 px-3 text-xs font-medium text-negative transition hover:bg-rose-500/10 disabled:opacity-50"
                  >
                    {pendingAction === 'delete' ? (
                      <LoaderCircle size={14} className="animate-spin" />
                    ) : (
                      <Trash2 size={14} />
                    )}
                    Excluir
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleDuplicate()}
                  disabled={isBusy || isUploading}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-line px-3 text-xs font-medium text-foreground transition hover:bg-raised disabled:opacity-50"
                >
                  {pendingAction === 'duplicate' ? (
                    <LoaderCircle size={14} className="animate-spin" />
                  ) : (
                    <Copy size={14} />
                  )}
                  Duplicar
                </button>
              </>
            ) : postId ? (
              <button type="button" onClick={() => setConfirming('delete')} disabled={isBusy || isUploading} className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-rose-400/20 px-3 text-xs font-medium text-negative transition hover:bg-rose-500/10 disabled:opacity-50">
                <Trash2 size={14} aria-hidden="true"/> Descartar<span className="max-sm:sr-only"> rascunho</span>
              </button>
            ) : null}
            {!lockedPost && (attempted && issues.length ? (
              <button type="button" className="studio-missing" onClick={() => { const first = firstIssue(issues); if (first) showIssue(first); }}>
                <AlertCircle size={15} aria-hidden="true"/>
                <span role="status">{issues.length === 1 ? 'Falta 1 ajuste' : `Faltam ${issues.length} ajustes`}</span>
                <span className="underline">Ver{issues.length > 1 && ' o primeiro'}</span>
              </button>
            ) : <span className="studio-summary text-xs text-muted">{profileCount} {profileCount === 1 ? 'perfil' : 'perfis'} · {useCustomSchedulePerNetwork ? 'Horários por rede' : `${scheduledDate.split('-').reverse().join('/')} às ${time}`} · {timeZone}</span>)}
          </div>

          <div className="studio-footer-main">
            {!lockedPost && (
              <>
                <button
                  type="button"
                  onClick={() => void executeSave(true, false, Date.now())}
                  disabled={isBusy || isUploading}
                  data-autosaves={canAutosave || undefined}
                  className="studio-save inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-line bg-raised px-4 text-xs font-medium text-foreground transition hover:bg-surface disabled:opacity-50"
                >
                  {pendingAction === 'draft' ? (
                    <LoaderCircle size={15} className="animate-spin" />
                  ) : (
                    <FileText size={14} />
                  )}
                  {canAutosave ? 'Salvar rascunho' : 'Voltar para rascunho'}
                </button>

                <button
                  type="button"
                  disabled={isBusy || isUploading}
                  onClick={() => requestPublish(true, Date.now())}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-brand-400/35 bg-brand-500/10 px-4 text-xs font-semibold text-brand-200 transition hover:bg-brand-500/20 disabled:opacity-50"
                >
                  <Send size={14} />
                  Publicar agora
                </button>

                <button
                  type="button"
                  disabled={isBusy || isUploading}
                  onClick={() => requestPublish(false, Date.now())}
                  className="button-primary px-5 text-xs disabled:opacity-50"
                >
                  {pendingAction === 'schedule' ? (
                    <LoaderCircle size={15} className="animate-spin" />
                  ) : (
                    <CalendarIcon size={15} />
                  )}
                  {pendingAction === 'schedule'
                    ? 'Agendando…'
                    : selectedPost && selectedPost.status !== 'draft'
                      ? 'Salvar alterações'
                      : 'Agendar'}
                </button>
              </>
            )}
          </div>
        </footer>

        {confirmScheduleModal && (
          <EditorConfirm
            title={confirmScheduleModal.publishNow ? 'Publicar agora?' : selectedPost && selectedPost.status !== 'draft' ? 'Salvar as alterações?' : 'Agendar esta publicação?'}
            actions={<>
              <button type="button" className="studio-button" onClick={() => setConfirmScheduleModal(null)}>Voltar</button>
              <button type="button" className="button-primary" onClick={() => void executeSave(false, confirmScheduleModal.publishNow, Date.now())}>
                {confirmScheduleModal.publishNow ? 'Publicar agora' : selectedPost && selectedPost.status !== 'draft' ? 'Salvar alterações' : 'Agendar'}
              </button>
            </>}
          >
            <p>{confirmScheduleModal.publishNow ? 'O envio começa em seguida para:' : 'Vai sair assim:'}</p>
            <ul>
              {plannedDestinations.map((d) => {
                const local = d.scheduledFor ? getDateTimeInputValues(d.scheduledFor, timeZone) : { date: scheduledDate, time };
                const { label, Icon } = platforms.find((p) => p.id === d.platform)!;
                return <li key={d.platform}>
                  <Icon size={16} aria-hidden="true"/>
                  <span>{label} · {accounts.find((a) => a.id === d.accountId)?.name || 'Perfil padrão'}</span>
                  {!confirmScheduleModal.publishNow && <strong>{local.date.split('-').reverse().join('/')} às {local.time}</strong>}
                </li>;
              })}
            </ul>
            {!confirmScheduleModal.publishNow && <p>Horários no fuso {timeZone}.</p>}
          </EditorConfirm>
        )}

        {confirming === 'leave' && (
          <EditorConfirm
            title="Sair sem salvar?"
            actions={<>
              <button type="button" className="button-primary" onClick={() => setConfirming(null)}>Continuar editando</button>
              <button type="button" className="studio-button studio-button-danger" onClick={() => void discardChanges()}>Descartar alterações</button>
            </>}
          >
            <p>{canAutosave
              ? 'Não foi possível guardar o que você mudou por último. Se sair agora, essa parte se perde.'
              : 'Esta publicação continua como estava antes. O que você mudou agora se perde.'}</p>
          </EditorConfirm>
        )}

        {confirming === 'delete' && (
          <EditorConfirm
            title={canAutosave ? 'Excluir este rascunho?' : 'Excluir esta publicação?'}
            actions={<>
              <button type="button" className="studio-button" onClick={() => setConfirming(null)}>Voltar</button>
              <button type="button" className="studio-button studio-button-danger" onClick={() => void handleDelete()}>Excluir</button>
            </>}
          >
            <p>{canAutosave ? 'O texto e as escolhas feitas aqui serão apagados.' : 'Ela sai do calendário e não será publicada.'}</p>
          </EditorConfirm>
        )}

        {confirming === 'retry' && (
          <EditorConfirm
            title="Tentar publicar de novo?"
            actions={<>
              <button type="button" className="studio-button" onClick={() => setConfirming(null)}>Voltar</button>
              <button type="button" className="button-primary" onClick={() => void handleRetry()}>Tentar novamente</button>
            </>}
          >
            <p>Só as redes que falharam serão tentadas. Onde já foi publicado, nada muda.</p>
          </EditorConfirm>
        )}
      </section>
    </dialog>
  );
}
