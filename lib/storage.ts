export type StoredFile = {
  id: string;
  merchantId: string;
  parentId: string;
  kind: string;
  key: string;
};

export type FileParent = {
  id: string;
  merchantId: string;
  kind: string;
  published?: boolean;
  storeActive?: boolean;
};

function hasFields(record: object, fields: string[]): boolean {
  return record != null && fields.every(field => Object.hasOwn(record, field));
}

function isSlug(value: string): boolean {
  return typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

/** Classify trusted records only. The caller checks private permissions on the parent. */
export function storageAccess(
  action: string,
  file: StoredFile,
  parent: FileParent,
): 'public' | 'private' | null {
  if (!hasFields(file, ['merchantId', 'kind', 'parentId', 'id', 'key'])
    || !hasFields(parent, ['merchantId', 'kind', 'id'])) return null;

  if (file.merchantId !== parent.merchantId || file.parentId !== parent.id) return null;
  if (![parent.merchantId, file.kind, parent.id, file.id].every(isSlug)) return null;
  if (file.key !== `${parent.merchantId}/${file.kind}/${parent.id}/${file.id}`) return null;

  switch (action) {
    case 'catalog.public.read':
      return file.kind === 'product-image' && parent.kind === 'product'
        && Object.hasOwn(parent, 'published') && parent.published === true
        && Object.hasOwn(parent, 'storeActive') && parent.storeActive === true
        ? 'public' : null;
    case 'supplier.document.read':
      return file.kind === 'supplier-document' && parent.kind === 'order' ? 'private' : null;
    case 'factory.attachment.read':
      return file.kind === 'factory-attachment' && parent.kind === 'request' ? 'private' : null;
    default:
      return null;
  }
}
