import { strictEqual } from 'node:assert';
import { test } from 'node:test';
import { storageAccess, type FileParent, type StoredFile } from '../lib/storage.ts';

const product: FileParent = {
  id: 'p1', merchantId: 'merchant-a', kind: 'product', published: true, storeActive: true,
};
const image: StoredFile = {
  id: 'image-1', merchantId: 'merchant-a', parentId: 'p1', kind: 'product-image',
  key: 'merchant-a/product-image/p1/image-1',
};
const order: FileParent = { id: 'o1', merchantId: 'merchant-a', kind: 'order' };
const document: StoredFile = {
  id: 'doc-1', merchantId: 'merchant-a', parentId: 'o1', kind: 'supplier-document',
  key: 'merchant-a/supplier-document/o1/doc-1',
};
const request: FileParent = { id: 'r1', merchantId: 'merchant-a', kind: 'request' };
const attachment: StoredFile = {
  id: 'file-1', merchantId: 'merchant-a', parentId: 'r1', kind: 'factory-attachment',
  key: 'merchant-a/factory-attachment/r1/file-1',
};

const cases = [
  ['catalog.public.read', image, product, 'public'],
  ['supplier.document.read', document, order, 'private'],
  ['factory.attachment.read', attachment, request, 'private'],
] as const;

for (const [action, file, parent, expected] of cases) {
  test(`${file.kind} on its ${parent.kind} is ${expected}`, () => {
    strictEqual(storageAccess(action, file, parent), expected);
  });

  test(`${file.kind} requires its exact read action`, () => {
    const actions = cases.map(([name]) => name);
    for (const other of [...actions, 'vendor.catalog.publish', 'supplier.order.read', action + ' ']) {
      if (other !== action) strictEqual(storageAccess(other, file, parent), null, other);
    }
  });

  test(`${file.kind} rejects a different parent kind with matching IDs`, () => {
    for (const kind of ['product', 'order', 'request', 'unknown']) {
      if (kind !== parent.kind) strictEqual(storageAccess(action, file, { ...parent, kind }), null);
    }
  });

  test(`${file.kind} rejects another file kind with a matching key`, () => {
    for (const kind of ['product-image', 'supplier-document', 'factory-attachment', 'other']) {
      if (kind === file.kind) continue;
      const key = file.key.replace(file.kind, kind);
      strictEqual(storageAccess(action, { ...file, kind, key }, parent), null);
    }
  });

  test(`${file.kind} cannot move to another merchant or parent`, () => {
    strictEqual(storageAccess(action, { ...file, merchantId: 'merchant-b' }, parent), null);
    strictEqual(storageAccess(action, file, { ...parent, merchantId: 'merchant-b' }), null);
    strictEqual(storageAccess(action, file, { ...parent, id: 'other' }), null);
    strictEqual(storageAccess(action, { ...file, parentId: 'other' }, parent), null);
  });

  test(`${file.kind} rejects substituted keys and relabeled files`, () => {
    const keys = [
      file.key.replace('merchant-a', 'merchant-b'),
      file.key.replace(file.parentId, 'other'),
      file.key.replace(file.kind, 'other-kind'),
      file.key.replace(file.id, 'other-file'),
      'https://example.invalid/' + file.key,
      '/' + file.key,
      file.key + '/../other',
      file.key + '?download=1',
      file.key + '.png',
    ];
    for (const key of keys) strictEqual(storageAccess(action, { ...file, key }, parent), null, key);
    strictEqual(storageAccess(action, { ...file, id: 'other-file' }, parent), null);
  });
}

const unsafeIds = [
  '..', '../x', 'a/b', 'a\\b', '%2e%2e', 'a%2fb', 'https://example.invalid',
  '', 'A', 'a_b', '-a', 'a-', 'a--b', 'a.png', 'a\n', 'a\0', '١',
];

test('an unsafe merchant slug is invalid even when both records and key agree', () => {
  for (const merchantId of unsafeIds) {
    const file = { ...image, merchantId, key: `${merchantId}/product-image/p1/image-1` };
    strictEqual(storageAccess('catalog.public.read', file, { ...product, merchantId }), null);
  }
});

test('an unsafe parent slug is invalid even when both records and key agree', () => {
  for (const id of unsafeIds) {
    const file = { ...document, parentId: id, key: `merchant-a/supplier-document/${id}/doc-1` };
    strictEqual(storageAccess('supplier.document.read', file, { ...order, id }), null);
  }
});

test('an unsafe file slug is invalid even when it matches the key', () => {
  for (const id of unsafeIds) {
    const file = { ...attachment, id, key: `merchant-a/factory-attachment/r1/${id}` };
    strictEqual(storageAccess('factory.attachment.read', file, request), null);
  }
});

test('numeric file IDs cannot masquerade as strings', () => {
  const file = { ...image, id: 123, key: 'merchant-a/product-image/p1/123' };
  // @ts-expect-error Exercise malformed runtime metadata.
  strictEqual(storageAccess('catalog.public.read', file, product), null);
});

test('inherited file or parent identities cannot produce a classification', () => {
  const inheritedFile = { __proto__: document } as unknown as StoredFile;
  const inheritedOrder = { __proto__: order } as unknown as FileParent;
  strictEqual(storageAccess('supplier.document.read', inheritedFile, order), null);
  strictEqual(storageAccess('supplier.document.read', document, inheritedOrder), null);
});

test('drafts and inactive stores cannot expose images through file metadata', () => {
  const spoofed = { ...image, published: true, storeActive: true, public: true };
  const base = { id: 'p1', merchantId: 'merchant-a', kind: 'product' };
  for (const flag of ['published', 'storeActive']) {
    for (const value of [false, 'true', 1, null]) {
      strictEqual(storageAccess('catalog.public.read', spoofed, { ...product, [flag]: value }), null);
    }
    strictEqual(storageAccess('catalog.public.read', spoofed, { ...base, [flag]: true }), null);
  }
});

test('inherited publication flags cannot make a product public', () => {
  const parent = { __proto__: product, id: 'p1', merchantId: 'merchant-a', kind: 'product' };
  strictEqual(storageAccess('catalog.public.read', image, parent), null);
});
