// Many wardrobe things now need a level. What a pigeon has already worn stays available to it.
export const MIGRATION_004 = `
ALTER TABLE pigeons ADD COLUMN kept TEXT[] NOT NULL DEFAULT '{}';
`;
