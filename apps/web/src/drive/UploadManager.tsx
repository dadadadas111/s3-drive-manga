/**
 * @file UploadManager.tsx
 * @description Multipart upload UI component.
 *
 * Allows the user to pick one or more files via a file input, then uploads
 * each one using the `uploadFileToS3` helper. Progress is tracked per-file
 * and displayed as a percentage bar.
 *
 * IMPL: Each file goes through the full three-phase S3 multipart handshake:
 *   1. POST /upload/init      — get uploadId + s3Key
 *   2. PUT × N parts directly to S3 presigned URLs
 *   3. POST /upload/complete  — assemble parts + create VFS node
 *
 * Files are uploaded sequentially to keep the UI simple. A production
 * version would cap concurrent uploads (e.g. Promise concurrency pool of 3).
 */

import { useState } from 'react';
import { uploadFileToS3, UploadProgressEvent } from '../lib/s3Upload';

/** Per-file upload state tracked in the component. */
interface FileUploadState {
  file: File;
  percent: number;
  status: 'pending' | 'uploading' | 'done' | 'error';
  error?: string;
}

interface UploadManagerProps {
  /** Optional VFS parent folder ObjectId. */
  parentId?: string;
  /** Called once all files have finished uploading. */
  onComplete: () => void;
}

/**
 * UploadManager — file picker + multipart upload progress panel.
 *
 * @param props.parentId   VFS folder to upload into.
 * @param props.onComplete Callback when the upload batch finishes.
 */
export default function UploadManager({ parentId, onComplete }: UploadManagerProps) {
  const [queue, setQueue] = useState<FileUploadState[]>([]);
  const [running, setRunning] = useState(false);

  /** Handle the file input change: queue selected files for upload. */
  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    setQueue(files.map((f) => ({ file: f, percent: 0, status: 'pending' })));
  };

  /**
   * Starts uploading all queued files sequentially.
   * Updates per-file progress state as each chunk completes.
   */
  const startUpload = async () => {
    setRunning(true);

    for (let i = 0; i < queue.length; i++) {
      const item = queue[i];

      // IMPL: mark this file as uploading
      setQueue((prev) =>
        prev.map((q, idx) => (idx === i ? { ...q, status: 'uploading' } : q)),
      );

      try {
        await uploadFileToS3(item.file, {
          parentId,
          onProgress: (evt: UploadProgressEvent) => {
            setQueue((prev) =>
              prev.map((q, idx) =>
                idx === i ? { ...q, percent: evt.percent } : q,
              ),
            );
          },
        });

        setQueue((prev) =>
          prev.map((q, idx) => (idx === i ? { ...q, status: 'done', percent: 100 } : q)),
        );
      } catch (err) {
        setQueue((prev) =>
          prev.map((q, idx) =>
            idx === i
              ? {
                  ...q,
                  status: 'error',
                  error: err instanceof Error ? err.message : 'Upload failed',
                }
              : q,
          ),
        );
      }
    }

    setRunning(false);
    onComplete();
  };

  return (
    <div
      style={{
        border: '1px solid #ccc',
        borderRadius: '8px',
        padding: '1rem',
        marginBottom: '1rem',
        background: '#fafafa',
      }}
    >
      <h3 style={{ marginTop: 0 }}>Upload files</h3>

      <input
        type="file"
        multiple
        accept="image/*"
        onChange={handleFilePick}
        disabled={running}
      />

      {queue.length > 0 && (
        <>
          <ul style={{ listStyle: 'none', padding: 0, marginTop: '0.75rem' }}>
            {queue.map((item, idx) => (
              <li key={idx} style={{ marginBottom: '0.5rem' }}>
                <span style={{ fontSize: '0.9rem' }}>{item.file.name}</span>
                {/* Progress bar */}
                <div
                  style={{
                    height: '6px',
                    background: '#e0e0e0',
                    borderRadius: '3px',
                    marginTop: '4px',
                  }}
                >
                  <div
                    style={{
                      height: '100%',
                      width: `${item.percent}%`,
                      background:
                        item.status === 'error'
                          ? '#c00'
                          : item.status === 'done'
                          ? '#2a9d2a'
                          : '#1a73e8',
                      borderRadius: '3px',
                      transition: 'width 0.2s',
                    }}
                  />
                </div>
                {item.status === 'error' && (
                  <span style={{ color: '#c00', fontSize: '0.8rem' }}>{item.error}</span>
                )}
              </li>
            ))}
          </ul>

          <button onClick={() => void startUpload()} disabled={running || queue.length === 0}>
            {running ? 'Uploading…' : 'Start upload'}
          </button>
        </>
      )}
    </div>
  );
}
