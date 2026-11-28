'use client'
import type { Customer } from '@/payload-types'
import { Icon } from './ShopIcon'
import { Modal, ErrorBox } from './client'

export function customerInitials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const segments = (word: string) =>
    [...new Intl.Segmenter('hi', { granularity: 'grapheme' }).segment(word)].map(
      (part) => part.segment,
    )
  return (
    words.length > 1
      ? words
          .slice(0, 2)
          .map((word) => segments(word)[0])
          .join('')
      : segments(words[0] || '')
          .slice(0, 2)
          .join('')
  ).toLocaleUpperCase()
}
export function customerPageAfterDelete(page: number, rowsOnPage: number) {
  return Math.max(1, rowsOnPage === 1 ? page - 1 : page)
}
export function CustomerCard({
  customer,
  onLedger,
  onEdit,
  onDelete,
  deleteDisabled = false,
}: {
  customer: Customer
  onLedger: () => void
  onEdit: () => void
  onDelete: () => void
  deleteDisabled?: boolean
}) {
  const action =
    'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700 disabled:cursor-not-allowed disabled:opacity-50'
  return (
    <article className="min-w-0 rounded-xl border border-[#e0e5e1] bg-white p-3 shadow-[0_1px_4px_#18322003] sm:p-4">
      <div className="flex min-w-0 items-center gap-3">
        <span
          aria-hidden="true"
          className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#e8f8ee] text-sm font-bold text-[#087c38]"
        >
          {customerInitials(customer.name) || <Icon name="user" size={20} />}
        </span>
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <h3 className="text-sm font-bold text-[#17291e]">{customer.name}</h3>
          <p className="mt-0.5 text-xs text-[#59655d]">{customer.phone}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-1 border-t border-[#edf0ed] pt-2">
        <button
          type="button"
          className={`${action} text-[#087c38] hover:bg-green-50`}
          onClick={onLedger}
          aria-label={`View ledger for ${customer.name}`}
        >
          <Icon name="book" size={16} />
          Ledger
        </button>
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            className={`${action} text-[#087c38] hover:bg-green-50`}
            onClick={onEdit}
            aria-label={`Edit ${customer.name}`}
          >
            <Icon name="edit" size={16} />
            Edit
          </button>
          <button
            type="button"
            className={`${action} text-red-600 hover:bg-red-50`}
            onClick={onDelete}
            disabled={deleteDisabled}
            aria-label={`Delete ${customer.name}`}
          >
            <Icon name="trash" size={16} />
            Delete
          </button>
        </div>
      </div>
    </article>
  )
}
export function DeleteCustomerConfirmation({
  customer,
  pending,
  error,
  onCancel,
  onConfirm,
}: {
  customer: Customer
  pending: boolean
  error: string
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <Modal
      title="Delete customer?"
      closeDisabled={pending}
      close={() => {
        if (!pending) onCancel()
      }}
    >
      <p className="text-sm leading-relaxed text-[#394c40]">
        Are you sure you want to delete this customer? Existing bills and payment history must
        remain protected.
      </p>
      <p className="mt-3 break-words text-sm font-bold [overflow-wrap:anywhere]">
        {customer.name} · {customer.phone}
      </p>
      <ErrorBox error={error} />
      <div className="mt-5 flex flex-wrap justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={pending}
          className="min-h-11 rounded-xl border px-4 py-3 text-sm font-bold disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-green-700"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={pending}
          className="min-h-11 rounded-xl bg-red-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-red-700"
        >
          {pending ? 'Deleting…' : 'Delete customer'}
        </button>
      </div>
    </Modal>
  )
}
