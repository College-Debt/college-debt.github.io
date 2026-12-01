export interface ViewerInfo {
  email: string;
  name: string;
  isAdmin: boolean;
}

export interface PlayerProfile {
  userKey: string;
  javaUuid: string | null;
  javaName: string | null;
  bedrockXuid: string | null;
  bedrockFloodgateUuid: string | null;
  bedrockGamertag: string | null;
  isBlocked: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WhitelistEntry {
  uuid: string;
  name: string;
}

export interface WhitelistOverrideEntry {
  uuid: string;
  name: string;
  note: string;
  addedBy: string;
  createdAt: string;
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
  }
}
