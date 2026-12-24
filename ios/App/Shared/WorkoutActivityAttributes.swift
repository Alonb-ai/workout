import Foundation
#if canImport(ActivityKit)
import ActivityKit

/// The workout Live Activity. Compiled into BOTH the app (which starts /
/// updates / ends it) and the RestTimerWidget extension (which draws it), so
/// the two always agree on the encoding.
@available(iOS 16.1, *)
struct WorkoutActivityAttributes: ActivityAttributes {
    typealias ContentState = WorkoutActivityState
}
#endif
