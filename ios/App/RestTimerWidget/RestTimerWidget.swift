import ActivityKit
import SwiftUI
import WidgetKit

/// Widget extension that draws the workout Live Activity. It has no home
/// screen widgets — only the lock-screen banner and the Dynamic Island. The
/// pieces are in `WorkoutActivityViews.swift`.
///
/// When a rest ends the activity goes stale (staleDate = restEndsAt), which is
/// what makes iOS redraw it as "go" with the app suspended.
@main
struct RestTimerWidgetBundle: WidgetBundle {
    var body: some Widget {
        WorkoutLiveActivity()
    }
}

struct WorkoutLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: WorkoutActivityAttributes.self) { context in
            let look = ActivityLook(context.state, isStale: context.isStale)
            ActivityLockScreen(look: look)
                .activityBackgroundTint(ActivityColor.background)
                .activitySystemActionForegroundColor(.white)
                .widgetURL(look.url)
        } dynamicIsland: { context in
            let look = ActivityLook(context.state, isStale: context.isStale)
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { ExpandedLeading(look: look) }
                DynamicIslandExpandedRegion(.trailing) { ExpandedTrailing(look: look) }
                DynamicIslandExpandedRegion(.bottom) { ExpandedBottom(look: look) }
            } compactLeading: {
                CompactLeading(look: look)
            } compactTrailing: {
                CompactTrailing(look: look)
            } minimal: {
                RestSwitch(look: look, background: .black) { ActivityGlyph(look: $0) }
            }
            .keylineTint(ActivityColor.accent)
            .widgetURL(look.url)
        }
    }
}
