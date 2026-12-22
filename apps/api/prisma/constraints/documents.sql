-- Documents: folders, stored documents and their versions. Idempotent (drop, then add).

ALTER TABLE doc_folders DROP CONSTRAINT IF EXISTS doc_folders_color_chk;
ALTER TABLE doc_folders ADD CONSTRAINT doc_folders_color_chk CHECK (color IN ('violet', 'sky', 'emerald', 'amber', 'rose', 'slate'));

-- A library document has no parent record; an attachment always names one.
ALTER TABLE stored_documents DROP CONSTRAINT IF EXISTS stored_documents_entity_chk;
ALTER TABLE stored_documents ADD CONSTRAINT stored_documents_entity_chk CHECK (("entityType" = 'general') = ("entityId" IS NULL));
ALTER TABLE stored_documents DROP CONSTRAINT IF EXISTS stored_documents_version_chk;
ALTER TABLE stored_documents ADD CONSTRAINT stored_documents_version_chk CHECK ("currentVersion" >= 1);
ALTER TABLE stored_documents DROP CONSTRAINT IF EXISTS stored_documents_deleted_chk;
ALTER TABLE stored_documents ADD CONSTRAINT stored_documents_deleted_chk CHECK ("deletedBy" IS NULL OR "deletedAt" IS NOT NULL);

ALTER TABLE stored_document_versions DROP CONSTRAINT IF EXISTS stored_document_versions_values_chk;
ALTER TABLE stored_document_versions ADD CONSTRAINT stored_document_versions_values_chk CHECK (version >= 1 AND ("sizeBytes" IS NULL OR "sizeBytes" >= 0));
