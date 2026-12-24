// Thumbnails take space on the disk too. Kept apart from size_bytes, which apps show as the size of the file.
// Files from before this count without their thumbnail.
export const MIGRATION_005 = `
ALTER TABLE media ADD COLUMN thumb_bytes INTEGER NOT NULL DEFAULT 0;
`;
