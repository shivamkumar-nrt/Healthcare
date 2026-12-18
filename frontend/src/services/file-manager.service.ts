import { clientApi } from '@/lib/client-api';
import { normalizeAssetUrl } from '@/lib/asset-url';

export const FILE_MANAGER_MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export interface MediaFile {
  id: string;
  folderId?: string | null;
  name: string;
  url: string;
  type: string;
  size: number;
  uploadedAt: string;
  alt?: string | null;
  caption?: string | null;
  title?: string | null;
  description?: string | null;
}

export interface MediaFolder {
  id: string;
  name: string;
  parentId?: string | null;
  description?: string | null;
  createdAt: string;
}

interface MediaItemsResponse {
  folders: MediaFolder[];
  files: MediaFile[];
}

interface UploadWithProgressOptions {
  folderId?: string;
  purpose?: 'cms';
  onProgress?: (progress: number) => void;
}

const parseUploadErrorMessage = (status: number, responseText: string): string => {
  let serverMessage = '';

  try {
    const parsed = JSON.parse(responseText) as {
      message?: string;
      error?: string;
    };
    serverMessage = parsed.message || parsed.error || '';
  } catch {
    serverMessage = '';
  }

  const normalized = serverMessage.toLowerCase();

  if (
    status === 413 ||
    normalized.includes('too large') ||
    normalized.includes('file size') ||
    normalized.includes('limit')
  ) {
    return 'File is too large. Maximum size is 10 MB per file.';
  }

  if (status === 415 || normalized.includes('unsupported')) {
    return 'Unsupported file type. Please choose a different file.';
  }

  if (status === 401) {
    return 'Your session expired. Please login again and retry.';
  }

  if (status === 403) {
    return 'You do not have permission to upload files.';
  }

  if (status >= 500) {
    const isGenericServerMessage =
      !serverMessage ||
      serverMessage.toLowerCase() === 'internal server error' ||
      serverMessage.toUpperCase() === 'INTERNAL_ERROR';

    return isGenericServerMessage
      ? 'Upload failed because the server could not save the file. Please check storage configuration and try again.'
      : `Upload failed on the server: ${serverMessage}`;
  }

  return serverMessage || `Upload failed (status ${status})`;
};

const mapMediaFile = (file: MediaFile): MediaFile => ({
  ...file,
  url: normalizeAssetUrl(file.url),
});

export const fileManagerService = {
  listItems: async (params?: {
    folderId?: string;
    includeAll?: boolean;
  }): Promise<MediaItemsResponse> => {
    const search = new URLSearchParams();
    if (params?.folderId) {
      search.set('folderId', params.folderId);
    }
    if (params?.includeAll) {
      search.set('includeAll', 'true');
    }

    const query = search.toString();
    const response = await clientApi<MediaItemsResponse>(
      `/file-manager/items${query ? `?${query}` : ''}`,
    );
    return {
      folders: response.folders,
      files: response.files.map(mapMediaFile),
    };
  },

  uploadFile: async (
    file: File,
    options: UploadWithProgressOptions = {},
  ): Promise<MediaFile> => {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/v1/file-manager/files/upload', true);

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && options.onProgress) {
          const percentComplete = Math.round((event.loaded / event.total) * 100);
          options.onProgress(percentComplete);
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const response = JSON.parse(xhr.responseText) as {
              data: MediaFile;
            };
            resolve(mapMediaFile(response.data));
          } catch {
            reject(new Error('Invalid JSON response from server'));
          }
          return;
        }

        reject(new Error(parseUploadErrorMessage(xhr.status, xhr.responseText)));
      };

      xhr.onerror = () => {
        reject(new Error('Network error during upload. Please check your connection.'));
      };

      const formData = new FormData();
      if (options.folderId) {
        formData.append('folderId', options.folderId);
      }
      if (options.purpose) {
        formData.append('purpose', options.purpose);
      }
      formData.append('file', file);

      xhr.send(formData);
    });
  },

  updateMeta: async (
    id: string,
    payload: {
      title?: string;
      alt?: string;
      caption?: string;
      description?: string;
    },
  ): Promise<MediaFile> => {
    const file = await clientApi<MediaFile>(`/file-manager/files/${id}/meta`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return mapMediaFile(file);
  },

  deleteFile: async (id: string): Promise<{ deleted: boolean }> => {
    return clientApi<{ deleted: boolean }>(`/file-manager/files/${id}`, {
      method: 'DELETE',
    });
  },

  createFolder: async (payload: {
    name: string;
    parentId?: string;
    description?: string;
  }): Promise<MediaFolder> => {
    return clientApi<MediaFolder>('/file-manager/folders', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteFolder: async (id: string): Promise<{ deleted: boolean }> => {
    return clientApi<{ deleted: boolean }>(`/file-manager/folders/${id}`, {
      method: 'DELETE',
    });
  },
};
