import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PriceVersionsPage } from '../src/features/catalog/PriceVersionsPage';
import { PriceForm } from '../src/features/catalog/PriceForm';
import { createCatalogApi } from '../src/features/catalog/api';
import type { PriceVersion } from '../src/features/catalog/types';
afterEach(cleanup);
const old: PriceVersion = {
  priceVersionId: '00000000-0000-4000-8000-000000000501',
  revision: 1,
  itemType: 'LAB',
  itemId: '00000000-0000-4000-8000-000000000201',
  amountVnd: 95000,
  effectiveFrom: '2020-01-01T00:00:00Z',
  itemCode: 'LAB-02',
  itemName: 'Huyết học cơ bản',
  createdBy: 'admin',
};
it('replaces a selected price explicitly and refreshes its withdrawal history', async () => {
  let posted: Record<string, unknown> | undefined;
  const transport = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      posted = JSON.parse(String(init.body));
      return Response.json({
        data: {
          priceVersionId: 'new-price',
          revision: 2,
          effectiveFrom: posted!.effectiveFrom,
        },
      });
    }
    return Response.json({
      data: {
        items: [
          {
            ...old,
            ...(posted
              ? { withdrawnAt: posted.effectiveFrom, replacedBy: 'new-price' }
              : {}),
          },
        ],
        total: 1,
      },
    });
  });
  render(
    <PriceVersionsPage
      api={createCatalogApi(transport)}
      session={{ actorType: 'STAFF', capabilities: ['ADMIN'] }}
    />,
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Đổi giá từ ngày…' }),
  );
  expect(screen.getByRole('form', { name: 'Đổi giá từ ngày' })).toBeTruthy();
  expect(screen.getByText(/95.000 VND/)).toBeTruthy();
  expect(screen.queryByLabelText('Hiệu lực đến (không bắt buộc)')).toBeNull();
  fireEvent.change(screen.getByLabelText('Số tiền (VND)'), {
    target: { value: '125000' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận đổi giá' }));
  await screen.findByText(/Đã tạo phiên bản giá #2/);
  expect(posted).toMatchObject({
    replacesPriceVersionId: old.priceVersionId,
    itemType: 'LAB',
    itemId: old.itemId,
    amountVnd: 125000,
  });
  expect(posted).not.toHaveProperty('effectiveTo');
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Đổi giá từ ngày…' }),
    ).toHaveProperty('disabled', true),
  );
  expect(screen.getByText(/Kết thúc ban đầu/)).toBeTruthy();
});
it.each(['lost', 'rejected'])(
  'handles %s replacement responses without duplicating an uncertain write',
  async (kind) => {
    const requests: Array<{ key: string | null; body: unknown }> = [];
    const api = createCatalogApi(async (_url, init) => {
      requests.push({
        key: new Headers(init?.headers).get('Idempotency-Key'),
        body: JSON.parse(String(init?.body)),
      });
      if (requests.length === 1) {
        if (kind === 'lost') throw new TypeError('Lost response');
        return Response.json(
          {
            error: {
              code: 'PRICE_VERSION_CONFLICT',
              message: 'Reload history',
            },
          },
          { status: 409 },
        );
      }
      return Response.json({
        data: {
          priceVersionId: 'new-price',
          revision: 2,
          effectiveFrom: '2030-01-01T00:00:00Z',
        },
      });
    });
    render(
      <PriceForm
        api={api}
        choices={[{ type: 'LAB', id: old.itemId, name: old.itemName }]}
        replacement={old}
        onSaved={() => {}}
      />,
    );
    fireEvent.change(screen.getByLabelText('Số tiền (VND)'), {
      target: { value: '125000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận đổi giá' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận đổi giá' }));
    await screen.findByRole('status');
    expect(requests).toHaveLength(2);
    expect(requests[0].key).toBeTruthy();
    expect(requests[0].body).toEqual(requests[1].body);
    if (kind === 'lost') expect(requests[0].key).toBe(requests[1].key);
    else expect(requests[0].key).not.toBe(requests[1].key);
  },
);
it('does not replace an already withdrawn price', async () => {
  const create = vi.fn();
  const api = { createPrice: create } as unknown as ReturnType<
    typeof createCatalogApi
  >;
  render(
    <PriceForm
      api={api}
      choices={[{ type: 'LAB', id: old.itemId, name: old.itemName }]}
      replacement={{ ...old, withdrawnAt: new Date().toISOString() }}
      onSaved={() => {}}
    />,
  );
  fireEvent.change(screen.getByLabelText('Số tiền (VND)'), {
    target: { value: '125000' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận đổi giá' }));
  await screen.findByRole('alert');
  expect(create).not.toHaveBeenCalled();
});
