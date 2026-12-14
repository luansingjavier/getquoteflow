"use client";

import { Archive, ArchiveRestore, Trash2 } from "lucide-react";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { archiveCustomerAction, deleteCustomerAction } from "../actions";

export function CustomerActions({ id, name, archived }: { id: string; name: string; archived: boolean }) {
  return (
    <>
      {archived ? (
        <ConfirmAction variant="outline" size="lg" action={() => archiveCustomerAction(id, false)}>
          <ArchiveRestore aria-hidden /> Restore
        </ConfirmAction>
      ) : (
        <ConfirmAction
          variant="outline"
          size="lg"
          action={() => archiveCustomerAction(id, true)}
          confirm={{
            title: `Archive ${name}?`,
            description: "The customer is hidden from lists and pickers. Their quotes are kept, and you can restore them at any time.",
            confirmLabel: "Archive",
          }}
        >
          <Archive aria-hidden /> Archive
        </ConfirmAction>
      )}
      <ConfirmAction
        variant="destructive"
        size="lg"
        action={() => deleteCustomerAction(id)}
        confirm={{
          title: `Delete ${name}?`,
          description: "This permanently removes the customer and cannot be undone. Customers with quotations cannot be deleted — archive them instead.",
          confirmLabel: "Delete permanently",
          destructive: true,
        }}
      >
        <Trash2 aria-hidden /> Delete
      </ConfirmAction>
    </>
  );
}
