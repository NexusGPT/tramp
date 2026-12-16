import { formatEuro, type Money, type SheetLanguage } from "@tramp/contracts";

/** Every word of the sheet, per language. TOTAL over SheetLanguage: a new language is a build error until its text exists. */
export interface SheetText {
  /** The mark the PRD names, in lower case, at the top of the sheet. */
  mark: string;
  title: string;
  watermark: string;
  intro(entity: string): string;
  labels: { supplier: string; amount: string; paidOn: string; reference: string; account: string; paidBy: string };
  noReference: string;
  request(entity: string): string;
  footer: string;
  months: readonly string[];
  amount(m: Money): string;
}

/** "1731.40" split as euros and cents, with a thousands separator of the language's choice. */
function amountParts(m: Money, thousands: string): { euros: string; cents: string } {
  return { euros: String(Math.floor(m.cents / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, thousands), cents: String(m.cents % 100).padStart(2, "0") };
}

export const SHEET_TEXT: Record<SheetLanguage, SheetText> = {
  en: {
    mark: "expected document, no accounting value",
    title: "A payment without its document",
    watermark: "NOT AN INVOICE",
    intro: (e) => `This sheet is not an invoice and not a receipt. ${e} made the payment below and has not yet received the supplier's own document for it.`,
    labels: { supplier: "Supplier", amount: "Amount paid", paidOn: "Paid on", reference: "Reference on the payment", account: "Paid from account", paidBy: "Paid by" },
    noReference: "none on the payment",
    request: (e) => `Please send the invoice or receipt for this payment, made out to ${e}, by replying to the email that came with this sheet.`,
    footer: "Made by tramp from the bank payment's own data. It is not a substitute for the supplier's document.",
    months: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    // the contract's formatEuro digits, with "EUR" written out
    amount: (m) => formatEuro(m).replace("€", "EUR "),
  },
  fr: {
    mark: "document attendu, sans valeur comptable",
    title: "Un paiement sans son document",
    watermark: "PAS UNE FACTURE",
    intro: (e) => `Cette feuille n'est ni une facture ni un reçu. ${e} a effectué le paiement ci-dessous et n'a pas encore reçu le document du fournisseur qui s'y rapporte.`,
    labels: { supplier: "Fournisseur", amount: "Montant payé", paidOn: "Payé le", reference: "Communication du paiement", account: "Payé depuis le compte", paidBy: "Payé par" },
    noReference: "aucune sur le paiement",
    request: (e) => `Merci d'envoyer la facture ou le reçu de ce paiement, au nom de ${e}, en répondant à l'e-mail qui accompagnait cette feuille.`,
    footer: "Établie par tramp à partir des données du paiement bancaire. Elle ne remplace pas le document du fournisseur.",
    months: ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."],
    amount: (m) => {
      const { euros, cents } = amountParts(m, " ");
      return `${euros},${cents} EUR`;
    },
  },
  nl: {
    mark: "verwacht document, zonder boekhoudkundige waarde",
    title: "Een betaling zonder document",
    watermark: "GEEN FACTUUR",
    intro: (e) => `Dit blad is geen factuur en geen ontvangstbewijs. ${e} heeft de onderstaande betaling gedaan en heeft het document van de leverancier nog niet ontvangen.`,
    labels: { supplier: "Leverancier", amount: "Betaald bedrag", paidOn: "Betaald op", reference: "Mededeling bij de betaling", account: "Betaald van rekening", paidBy: "Betaald door" },
    noReference: "geen bij de betaling",
    request: (e) => `Stuur ons de factuur of het ontvangstbewijs van deze betaling, op naam van ${e}, door te antwoorden op de e-mail waarbij dit blad zat.`,
    footer: "Gemaakt door tramp op basis van de gegevens van de bankbetaling. Het vervangt het document van de leverancier niet.",
    months: ["jan.", "feb.", "mrt.", "apr.", "mei", "jun.", "jul.", "aug.", "sep.", "okt.", "nov.", "dec."],
    amount: (m) => {
      const { euros, cents } = amountParts(m, ".");
      return `EUR ${euros},${cents}`;
    },
  },
};
