import Foundation

/// One date chip: a day of the month still missing an invoice, and its total in whole euros.
struct MatchedDayChip: Equatable, Identifiable {
    let date: String
    let label: String      // "10 Nov"
    let amount: String     // "€1,881"
    let late: Bool         // red dot: that day holds a late or paid-twice payment
    var id: String { date }
}

/// The chips above the list and the two filters on it (a chip, the search words). Pure.
enum MatchedFilter {
    /// Days with a late payment first, then by date, as drawn (10 Nov red, then 4, 18, 26 Nov).
    static func chips(_ response: ListMovementsResponse, today: String) -> [MatchedDayChip] {
        let lateDays = Set(response.items.filter { MatchedRules.text(for: $0, today: today).tone == .late }.map(\.date))
        return response.missingDays
            .map { MatchedDayChip(date: $0.date, label: MatchedDates.dayMonth($0.date),
                                  amount: wholeEuros($0.total.cents), late: lateDays.contains($0.date)) }
            .sorted { ($0.late ? 0 : 1, $0.date) < ($1.late ? 0 : 1, $1.date) }
    }

    /// Whole euros, cents dropped (the drawn chips: €214.60 → "€214", €1,881.01 → "€1,881").
    static func wholeEuros(_ cents: Int) -> String {
        EuroParts(cents: cents).whole
    }

    /// The rows shown: the chip's day (nil = all), then every word of the search found in the row.
    static func rows(_ items: [MovementRow], day: String?, query: String, today: String) -> [MovementRow] {
        let words = fold(query).split(separator: " ").map(String.init)
        return items.filter { row in
            if let day, row.date != day { return false }
            guard !words.isEmpty else { return true }
            let hay = haystack(row, today: today)
            return words.allSatisfy { hay.contains($0) }
        }
    }

    /// Everything a person may type to find a row: supplier, document, detail line, amount, date, tag.
    static func haystack(_ row: MovementRow, today: String) -> String {
        let text = MatchedRules.text(for: row, today: today)
        let money = EuroParts(cents: row.amount.cents)
        let plain = money.full.replacingOccurrences(of: ",", with: "")
        return fold([row.counterparty, row.documentLabel ?? "", text.detail, text.tag, money.full, plain,
                     MatchedDates.dayMonth(row.date)].joined(separator: " | "))
    }

    /// Case and accent folded ("Intérieur" is found by "interieur").
    static func fold(_ s: String) -> String {
        s.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: Locale(identifier: "en"))
            .lowercased()
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
