/** OpusClip help pages read on 2026-12-16 via https://help.opus.pro/llms.txt. */
export const DOCS_CHECKED = "2026-12-16";

export const DOC = {
  index: "https://help.opus.pro/llms.txt",
  overview: "https://help.opus.pro/api-reference/overview",
  limitations: "https://help.opus.pro/api-reference/limitation",
  uploadV2: "https://help.opus.pro/api-reference/endpoints/upload-video-create-project",
  createProject: "https://help.opus.pro/api-reference/endpoints/create-project",
  getClips: "https://help.opus.pro/api-reference/endpoints/get-clips",
  quickstart: "https://help.opus.pro/api-reference/quickstart",
  localUploads: "https://help.opus.pro/docs/article/local-file-uploads",
  videoSources: "https://help.opus.pro/docs/article/video-sources-supported",
  cropFaq: "https://help.opus.pro/docs/article/get-clips-faq-2",
  webhook: "https://help.opus.pro/api-reference/webhook",
} as const;

/**
 * Figures from the pages above. They are documentation, not a measurement of an account.
 * Two size caps disagree; both are kept.
 */
export const PLAN = {
  rateLimitPerMinute: 30,
  maxDurationHours: 10,
  maxFileSizeGbApiOverview: 30,
  maxFileSizeGbLocalUploadsHelp: 10,
  concurrencyProBetaAndMax: 4,
  concurrencyBusiness: 50,
  monthlyHoursProBetaAndMax: 15,
  monthlyCreditsProBetaAndMax: 900,
  apiProjectMinCredits: 10,
  creditMinutes: 1,
  projectExpireDays: 30,
  plansWithApi: ["Pro (Beta)", "Max", "Business"] as const,
} as const;

export const MAX_DURATION_S = PLAN.maxDurationHours * 60 * 60;
/** Default capture cap: 10 × 1024 MB, the stricter local-uploads figure. */
export const DEFAULT_MAX_CAPTURE_MB = 10 * 1024;

export const UPLOAD_LINKS_V2_URL = "https://api.opus.pro/api/upload-links-v2";
export const CLIP_PROJECTS_URL = "https://api.opus.pro/api/clip-projects";
export const EXPORTABLE_CLIPS_URL = "https://api.opus.pro/api/exportable-clips";
