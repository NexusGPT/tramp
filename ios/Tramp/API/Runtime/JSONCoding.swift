import Foundation

/// A write-body field that is optional AND nullable: the contract's three nulls.
/// `.absent` leaves the stored value unchanged, `.null` clears it, `.value` sets it.
public enum Field<Wrapped: Codable & Hashable & Sendable>: Hashable, Sendable {
    case absent
    case null
    case value(Wrapped)

    public var wrapped: Wrapped? {
        if case .value(let v) = self { return v }
        return nil
    }
}

extension KeyedDecodingContainer {
    func decodeField<T: Codable & Hashable & Sendable>(_ type: T.Type, forKey key: Key) throws -> Field<T> {
        guard contains(key) else { return .absent }
        if try decodeNil(forKey: key) { return .null }
        return .value(try decode(T.self, forKey: key))
    }
}

extension KeyedEncodingContainer {
    mutating func encodeField<T: Codable & Hashable & Sendable>(_ field: Field<T>, forKey key: Key) throws {
        switch field {
        case .absent: return
        case .null: try encodeNil(forKey: key)
        case .value(let v): try encode(v, forKey: key)
        }
    }
}

/// A coding key built from any string (the discriminator of a union).
public struct AnyCodingKey: CodingKey, Hashable, Sendable {
    public let stringValue: String
    public let intValue: Int? = nil
    public init(_ string: String) { stringValue = string }
    public init?(stringValue: String) { self.stringValue = stringValue }
    public init?(intValue: Int) { return nil }
}

/// Any JSON value: where the contract describes free-form data (event detail, the interface description).
public enum JSONValue: Codable, Hashable, Sendable {
    case string(String)
    case number(Double)
    case bool(Bool)
    case object([String: JSONValue])
    case array([JSONValue])
    case null

    public init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let v = try? c.decode(Bool.self) { self = .bool(v) }
        else if let v = try? c.decode(Double.self) { self = .number(v) }
        else if let v = try? c.decode(String.self) { self = .string(v) }
        else if let v = try? c.decode([JSONValue].self) { self = .array(v) }
        else { self = .object(try c.decode([String: JSONValue].self)) }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .string(let v): try c.encode(v)
        case .number(let v): try c.encode(v)
        case .bool(let v): try c.encode(v)
        case .object(let v): try c.encode(v)
        case .array(let v): try c.encode(v)
        case .null: try c.encodeNil()
        }
    }
}
