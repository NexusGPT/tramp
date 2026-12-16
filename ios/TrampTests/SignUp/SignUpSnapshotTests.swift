import SwiftUI
import XCTest
@testable import Tramp

/// SIGNUP-040…059: every set-up step and state at 390x844 (and the drawn step at 375), light and dark,
/// written to DS_CAPTURE_DIR for the eye check against mockups/signin.html#n3.
@MainActor
final class SignUpSnapshotTests: XCTestCase {
    private static let api = TrampClient(baseURL: URL(string: "http://stub.invalid")!, token: { nil }, signedOut: {})

    private static var group: SignUpForm {
        var f = SignUpForm(email: "camille@centres-example.test", code: "482913", shape: .group,
                           organisationName: "Groupe Aurore", word: .centres, personName: "Camille Lefèvre")
        ["Centre Aurore", "Centre Lumen", "Centre Cobalt"].forEach { f.addEntity($0) }
        return f
    }

    private static var solo: SignUpForm {
        SignUpForm(email: "ines@solo-example.test", code: "482913", shape: .oneCompany,
                   organisationName: "Atelier Martin", personName: "Inès Martin")
    }

    private static var longNames: SignUpForm {
        var f = group
        f.entities = []
        ["Studio Quartz Architecture & Intérieur S", "Delvaux Transport & Logistique BVBA", "Centre Lumen"]
            .forEach { f.addEntity($0) }
        f.organisationName = "Groupe Hendrickx Print & Distribution SA"
        return f
    }

    private func model(_ step: SignUpModel.Step, _ form: SignUpForm, status: SignUpModel.Status = .idle) -> SignUpModel {
        let m = SignUpModel(api: Self.api, step: step, form: form, signIn: { _ in })
        m.status = status
        return m
    }

    /// A phone: 54 points of status bar, then the screen, 844 high in all.
    private func phone(_ m: SignUpModel, width: CGFloat) -> some View {
        VStack(spacing: 0) {
            Color.clear.frame(height: 54)
            SignUpContent(model: m)
        }
        .frame(width: width, height: 844)
        .background(TrampScreenBackground())
    }

    private func shoot(_ name: String, _ m: @autoclosure () -> SignUpModel, widths: [CGFloat] = [390]) throws {
        for width in widths {
            var pair: [UIImage] = []
            for dark in [false, true] {
                let file = "signup-\(name)-\(Int(width))-\(dark ? "dark" : "light")"
                let image = try DSRenderer.snapshot(phone(m(), width: width), name: file, width: width, dark: dark)
                XCTAssertEqual(image.size.height, 844, accuracy: 1, file)
                pair.append(image)
            }
            XCTAssertNotEqual(pair[0].pngData(), pair[1].pngData(), "\(name): dark mode changed nothing")
        }
    }

    /// The full logo built here for the design system (lead, 15 Dec 2026): 132 wide as drawn on #n1.
    func test_SIGNUP040_trampLogo() throws {
        for dark in [false, true] {
            let view = TrampLogo().padding(TrampMetrics.screenMargin).frame(width: 390).background(TrampScreenBackground())
            let image = try DSRenderer.snapshot(view, name: "signup-logo-390-\(dark ? "dark" : "light")", width: 390, dark: dark)
            // Drawn 132x85 with the SVG's own margins; fitted to the paths it is 132 wide and about 80 high.
            let logoHeight = image.size.height - 2 * TrampMetrics.screenMargin
            XCTAssertTrue((75...90).contains(logoHeight), "logo is \(logoHeight) high: it no longer fills its frame")
        }
    }
    func test_SIGNUP041_personCodeExpired() throws {
        try shoot("5-person-code-expired", model(.person, Self.group, status: .signInAgain(SignUpCopy.codeExpired)))
    }
    /// The approved drawing, mockups/signin.html#n3, at both widths.
    func test_SIGNUP044_shapeGroupAsDrawn() throws { try shoot("3-shape-group", model(.shape, Self.group), widths: [390, 375]) }
    func test_SIGNUP045_shapeOneCompany() throws { try shoot("3-shape-one", model(.shape, Self.solo)) }
    func test_SIGNUP046_shapeNothingChosen() throws { try shoot("3-shape-empty", model(.shape, SignUpForm())) }
    func test_SIGNUP047_shapeLongNames() throws { try shoot("3-shape-long", model(.shape, Self.longNames)) }
    func test_SIGNUP048_namesGroup() throws { try shoot("4-names-group", model(.names, Self.group)) }
    func test_SIGNUP049_namesOne() throws { try shoot("4-names-one", model(.names, Self.solo)) }
    func test_SIGNUP050_personGroup() throws { try shoot("5-person-group", model(.person, Self.group)) }
    func test_SIGNUP051_personOne() throws { try shoot("5-person-one", model(.person, Self.solo)) }
    func test_SIGNUP052_personWorking() throws { try shoot("5-person-working", model(.person, Self.solo, status: .working)) }
    func test_SIGNUP053_personNotBuilt() throws {
        try shoot("5-person-not-built", model(.person, Self.group, status: .failed(ErrorWording.text(for: "not_built"))))
    }
    func test_SIGNUP054_personEntitiesMissing() throws {
        try shoot("5-person-missing", model(.person, Self.group, status: .entitiesMissing(["Centre Cobalt"], token: "t")))
    }
    func test_SIGNUP055_personLongNames() throws { try shoot("5-person-long", model(.person, Self.longNames)) }
}
