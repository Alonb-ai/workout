import Foundation
import UIKit
import Capacitor
#if canImport(FoundationModels)
import FoundationModels
#endif

/// Estimates a meal's nutrition with Apple Intelligence (the on-device
/// Foundation Model, iOS 26+; photos from iOS 27). Free, no key, nothing leaves the
/// phone. JS side: `src/features/nutrition/estimate.ts`, which falls back to the
/// owner's Claude API key when this is unavailable or fails.
///
/// The model is weak-linked (`-weak_framework FoundationModels`), so the app
/// still launches on iOS versions without the framework.
@objc(NutritionEstimatorPlugin)
public class NutritionEstimatorPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NutritionEstimatorPlugin"
    public let jsName = "NutritionEstimator"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "availability", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "estimate", returnType: CAPPluginReturnPromise)
    ]

    @objc func availability(_ call: CAPPluginCall) {
        #if canImport(FoundationModels)
        if #available(iOS 26.0, *) {
            switch SystemLanguageModel.default.availability {
            case .available:
                call.resolve(["available": true])
            case .unavailable(let reason):
                call.resolve(["available": false, "reason": String(describing: reason)])
            }
            return
        }
        #endif
        call.resolve(["available": false, "reason": "unsupportedOS"])
    }

    @objc func estimate(_ call: CAPPluginCall) {
        let description = call.getString("description") ?? ""
        let notes = call.getString("notes") ?? ""
        let photos = call.getArray("photos", String.self) ?? []

        #if canImport(FoundationModels)
        if #available(iOS 26.0, *) {
            guard case .available = SystemLanguageModel.default.availability else {
                call.reject("Apple Intelligence is not available", "unavailable")
                return
            }
            // One photo is enough to recognise a plate, and it keeps the
            // on-device model inside its context window. Image input needs
            // iOS 27 at run time AND the iOS 27 SDK at build time
            // (FM_IMAGE_INPUT is set only for *27* SDKs in the build settings),
            // so an older Xcode still builds a text-only estimator.
            var image: CGImage? = nil
            #if FM_IMAGE_INPUT
            if #available(iOS 27.0, *) {
                image = photos.first.flatMap(Self.cgImage(fromDataUrl:))
            }
            #endif
            if description.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && image == nil {
                call.reject("Nothing to estimate", "empty")
                return
            }
            let prompt = Self.prompt(description: description, notes: notes, hasPhoto: image != nil)
            Task {
                do {
                    let estimate = try await Self.run(prompt: prompt, image: image)
                    call.resolve([
                        "kcal": estimate.kcal,
                        "proteinG": estimate.proteinGrams,
                        "carbsG": estimate.carbsGrams,
                        "fatG": estimate.fatGrams,
                        "items": estimate.items.map { ["name": $0.name, "amount": $0.amount] },
                        "confidence": Self.label(estimate.confidence),
                        "model": "apple-on-device"
                    ])
                } catch {
                    call.reject(String(describing: error), "failed")
                }
            }
            return
        }
        #endif
        call.reject("Apple Intelligence needs iOS 26", "unavailable")
    }

    private static let instructions = """
    You are a nutrition estimator for a strength-training log. Estimate the \
    nutrition of ONE meal from the user's description and/or photo. Assume \
    typical Israeli home portions when amounts are missing. Give totals for the \
    whole meal. Write item names and amounts in Hebrew.
    """

    private static func prompt(description: String, notes: String, hasPhoto: Bool) -> String {
        var lines: [String] = []
        let d = description.trimmingCharacters(in: .whitespacesAndNewlines)
        lines.append(d.isEmpty ? "No text description; use the photo." : "What I ate: \(d)")
        let n = notes.trimmingCharacters(in: .whitespacesAndNewlines)
        if !n.isEmpty { lines.append("Notes: \(n)") }
        if hasPhoto { lines.append("A photo of the meal is attached.") }
        lines.append("Estimate calories, protein, carbohydrates and fat for the whole meal.")
        return lines.joined(separator: "\n")
    }

    #if canImport(FoundationModels)
    @available(iOS 26.0, *)
    private static func run(prompt: String, image: CGImage?) async throws -> MealEstimate {
        let session = LanguageModelSession(instructions: instructions)
        #if FM_IMAGE_INPUT
        if #available(iOS 27.0, *), let image {
            return try await session.respond(generating: MealEstimate.self) {
                prompt
                Attachment(image)
            }.content
        }
        #endif
        return try await session.respond(to: prompt, generating: MealEstimate.self).content
    }

    @available(iOS 26.0, *)
    private static func label(_ c: EstimateConfidence) -> String {
        switch c {
        case .low: return "low"
        case .medium: return "medium"
        case .high: return "high"
        }
    }
    #endif

    private static func cgImage(fromDataUrl url: String) -> CGImage? {
        guard let comma = url.firstIndex(of: ",") else { return nil }
        let b64 = String(url[url.index(after: comma)...])
        guard let data = Data(base64Encoded: b64) else { return nil }
        return UIImage(data: data)?.cgImage
    }
}

#if canImport(FoundationModels)
@available(iOS 26.0, *)
@Generable
struct MealItem {
    @Guide(description: "Food name in Hebrew")
    var name: String
    @Guide(description: "Estimated amount in Hebrew, e.g. 150 גרם or 2 פרוסות")
    var amount: String
}

@available(iOS 26.0, *)
@Generable
enum EstimateConfidence {
    case low
    case medium
    case high
}

@available(iOS 26.0, *)
@Generable
struct MealEstimate {
    @Guide(description: "Each food in the meal with its estimated amount")
    var items: [MealItem]
    @Guide(description: "Total energy of the whole meal in kilocalories")
    var kcal: Int
    @Guide(description: "Total protein of the whole meal in grams")
    var proteinGrams: Double
    @Guide(description: "Total carbohydrates of the whole meal in grams")
    var carbsGrams: Double
    @Guide(description: "Total fat of the whole meal in grams")
    var fatGrams: Double
    @Guide(description: "How sure the estimate is: low when portions are unclear")
    var confidence: EstimateConfidence
}
#endif
