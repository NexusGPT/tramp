/** What an S3-compatible store needs (docs/HOSTING.md presets), and the signing region read from its endpoint. */

export interface S3Config {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** S3_REGION; absent → regionOf(endpoint). */
  region?: string;
  /** S3_FORCE_PATH_STYLE; absent → true. */
  pathStyle?: boolean;
}

export interface S3Deps {
  now?: () => Date;
  fetch?: typeof fetch;
  log?: (line: string) => void;
  timeoutMs?: number;
}

/**
 * The signing region from the endpoint, since the settings carry none: Cloudflare R2 signs as `auto`,
 * `s3.<region>.<provider>` names its region, anything else signs as `us-east-1` (MinIO, rclone, Garage).
 */
export function regionOf(endpoint: string): string {
  const host = new URL(endpoint).hostname;
  if (host.endsWith(".r2.cloudflarestorage.com")) return "auto";
  const named = /^s3[.-]([a-z]{2}(?:-[a-z]+)+-?\d*)\./.exec(host);
  return named?.[1] ?? "us-east-1";
}
