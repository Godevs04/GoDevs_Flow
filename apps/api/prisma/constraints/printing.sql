-- Printing rules (see prisma/schema/printing.prisma).

ALTER TABLE document_templates DROP CONSTRAINT IF EXISTS document_templates_version_chk;
ALTER TABLE document_templates ADD CONSTRAINT document_templates_version_chk CHECK (version >= 1);
ALTER TABLE document_template_versions DROP CONSTRAINT IF EXISTS document_template_versions_version_chk;
ALTER TABLE document_template_versions ADD CONSTRAINT document_template_versions_version_chk CHECK (version >= 1);
ALTER TABLE printer_profiles DROP CONSTRAINT IF EXISTS printer_profiles_size_chk;
ALTER TABLE printer_profiles ADD CONSTRAINT printer_profiles_size_chk CHECK (coalesce("widthMm", 1) > 0 AND coalesce("charsPerLine", 1) > 0);
