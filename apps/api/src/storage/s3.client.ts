/**
 * @file s3.client.ts
 * @description Factory that builds a singleton AWS S3Client from environment
 * variables. Using AWS SDK v3 so only the S3 subpackage is bundled.
 *
 * Required env vars:
 *   AWS_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY
 */

import { S3Client } from '@aws-sdk/client-s3';

/**
 * Creates and returns a configured S3Client.
 * Call once at module initialisation; reuse the instance for all operations.
 *
 * @returns A ready-to-use S3Client.
 */
export function createS3Client(): S3Client {
  return new S3Client({
    region: process.env.AWS_REGION ?? 'ap-southeast-1',
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID ?? '',
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY ?? '',
    },
  });
}
