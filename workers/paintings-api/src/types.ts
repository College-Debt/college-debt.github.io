export interface ViewerInfo {
  email: string;
  name: string;
  isAdmin: boolean;
}

export interface PlayerProfile {
  id: string;
  email: string | null;
  userKey: string | null;
  javaUuid: string | null;
  javaName: string | null;
  bedrockXuid: string | null;
  bedrockFloodgateUuid: string | null;
  bedrockGamertag: string | null;
  note: string;
  isBlocked: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WhitelistEntry {
  uuid: string;
  name: string;
}

export interface GalleryPainting {
  slug: string;
  title: string;
  author: string;
  width: number;
  height: number;
  textureUrl: string;
  submittedBy: string | null;
  canEdit: boolean;
}

export interface PublishItemInput {
  title: string;
  author: string;
  width: number;
  height: number;
  scale: number;
  filenameHint?: string;
  pngBase64: string;
}

export interface PublishResultPainting {
  slug: string;
  title: string;
  author: string;
  width: number;
  height: number;
}

export interface AudioLimits {
  discMaxBytes: number;
  discMaxSeconds: number;
  hornMaxBytes: number;
  hornMaxSeconds: number;
  packLimitBytes: number;
}

export interface AudioPackStatus {
  sourceAudioBytes: number;
  releaseZipBytes: number;
  limitBytes: number;
  exceedsServerLimit: boolean;
  downloadUrl: string;
  tagName: string;
  checkedAt: string | null;
}

export interface GalleryMusicDisc {
  slug: string;
  title: string;
  artist: string;
  durationSeconds: number;
  comparatorOutput: number;
  discColor: number;
  audioBytes: number;
  audioUrl: string;
  submittedBy: string | null;
  canEdit: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GalleryGoatHorn {
  slug: string;
  title: string;
  durationSeconds: number;
  useDuration: number;
  range: number;
  audioBytes: number;
  audioUrl: string;
  submittedBy: string | null;
  canEdit: boolean;
  createdAt: string;
  updatedAt: string;
}

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

declare global {
  interface Env {
    AZURE_TENANT_ID?: string;
    AZURE_CLIENT_ID?: string;
    AZURE_CLIENT_SECRET?: string;
    WHITELIST_SYNC_TOKEN?: string;
    FLOODGATE_USERNAME_PREFIX?: string;
    FLOODGATE_REPLACE_SPACES?: string;
    AUDIO_GITHUB_REPO?: string;
    AUDIO_RELEASE_WORKFLOW_FILE?: string;
    AUDIO_DISC_MAX_BYTES?: string;
    AUDIO_HORN_MAX_BYTES?: string;
    AUDIO_DISC_MAX_SECONDS?: string;
    AUDIO_HORN_MAX_SECONDS?: string;
    AUDIO_PACK_LIMIT_BYTES?: string;
  }
}
