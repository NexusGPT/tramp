import { type DragEvent, useState } from "react";
import { Card, CardHead, EmptyState, ErrorState, Icon, formatMoney } from "../../components";
import { ACCEPT_ATTR, type AddDocument } from "./useAddDocument";
import { fullDay, type Movement, needsDocument, stateLine } from "./wording";

/** The four details tramp checks on a document, written from the payment's own data (GetMovementResponse.expected). */
function FourDetails({ m }: { m: Movement }) {
  const rows = [
    ["Supplier", m.expected.supplier],
    ["Amount", formatMoney(m.expected.amount)],
    ["Date", `On or before ${fullDay(m.expected.paidOn)}`],
    ["Bank account", "The one that was paid"],
  ] as const;
  return (
    <div className="pm-four">
      <p className="pm-four-lab" id="pm-four-lab">tramp then checks 4 details</p>
      <ul aria-labelledby="pm-four-lab">
        {rows.map(([label, value]) => (
          <li key={label} className="pm-four-row">
            <i aria-hidden="true" />
            <span>{label}</span>
            <b>{value}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The drop zone: a real button for the file picker, and a target for a dropped file. */
function DropZone({ add }: { add: AddDocument }) {
  const [over, setOver] = useState(false);
  const sending = add.state.kind === "sending";
  const onDrop = (e: DragEvent<HTMLButtonElement>) => {
    e.preventDefault();
    setOver(false);
    const file = e.dataTransfer.files[0];
    if (file) void add.send(file);
  };
  return (
    <button
      type="button"
      className="pm-drop"
      data-over={over ? "" : undefined}
      aria-busy={sending}
      disabled={sending}
      onClick={add.open}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
    >
      <i className="pm-drop-mark" aria-hidden="true">
        <Icon name="upload" />
      </i>
      <b>{add.state.kind === "sending" ? `Reading ${add.state.fileName}` : "Drop the invoice here"}</b>
      <span role="status">
        {add.state.kind === "sending" ? "tramp checks the 4 details" : add.state.kind === "refused" ? add.state.message : "A PDF, a photo or an email"}
      </span>
    </button>
  );
}

/** The document side: the drop zone while the payment waits, else the document that closed it. */
export function DocumentCard({ m, add }: { m: Movement; add: AddDocument }) {
  const doc = m.matchedDocument;
  return (
    <Card className="pm-doc" aria-labelledby="pm-doc-title">
      <CardHead id="pm-doc-title" title="Document" aside={doc ? "Matched" : "None yet"} />
      {doc ? (
        <div className="pm-doc-matched">
          <Icon name="doc" />
          <span>
            <b>{doc.invoiceNumber ? `Invoice ${doc.invoiceNumber}` : (doc.supplier ?? "Document")}</b>
            <small>
              {[doc.supplier, doc.total ? formatMoney(doc.total) : null, doc.date ? fullDay(doc.date) : null].filter(Boolean).join(" · ")}
            </small>
          </span>
        </div>
      ) : !needsDocument(m) ? (
        <EmptyState size="inline" title={stateLine(m).text} text="No document is asked for this payment." />
      ) : (
        <>
          <input
            ref={add.input}
            className="pm-file"
            type="file"
            accept={ACCEPT_ATTR}
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void add.send(file);
            }}
          />
          <DropZone add={add} />
          {add.state.kind === "error" && (
            <div className="pm-doc-error">
              <ErrorState
                title="The document was not added"
                text={add.state.message}
                onRetry={() => {
                  add.dismiss();
                  add.open();
                }}
              />
            </div>
          )}
          <FourDetails m={m} />
          <p className="pm-photo">
            <Icon name="cam" />
            <span>
              Photograph it<small>in the tramp app on your phone</small>
            </span>
          </p>
        </>
      )}
    </Card>
  );
}
