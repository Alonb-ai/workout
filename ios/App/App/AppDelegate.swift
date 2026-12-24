import UIKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Apple Watch link: up before the web view, so sets the watch delivers
        // while iOS only wakes the app in the background still reach the inbox.
        WatchSync.shared.activate()
        // Same for the Live Activity's buttons, which run in this process.
        WorkoutActivityStore.shared.installHandler()
        #if DEBUG
        if ActivityDemo.requested { ActivityDemo.start() }
        #endif
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ application: UIApplication,
                     configurationForConnecting connectingSceneSession: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration",
                                          sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}

#if DEBUG
/// Puts a sample workout on the Live Activity so CI can photograph the real
/// Dynamic Island in a simulator. Launch argument: -activityDemo
enum ActivityDemo {
    static let requested = CommandLine.arguments.contains("-activityDemo")

    static func start() {
        let now = Date().timeIntervalSince1970 * 1000
        let step = ActivityStep(exerciseId: "demo", exerciseName: "לחיצת חזה במוט", setIndex: 2, setNumber: 3,
                                setCount: 4, isDrop: false, weight: 62.5, reps: 9, restSec: 120, restLabel: "לחיצת חזה במוט", last: .init(weight: 60, reps: 9))
        let plan = ActivityPlan(workoutId: "demo", workoutName: "אימון A", startedAt: now - 1_260_000,
                                done: 7, planned: 18, record: false, steps: [step])
        // The app has to be in front for iOS to allow a new activity.
        DispatchQueue.main.asyncAfter(deadline: .now() + 5) {
            let t = Date().timeIntervalSince1970 * 1000
            Task { @MainActor in
                let store = WorkoutActivityStore.shared
                let rest = ActivityRest(startedAt: t, endsAt: t + 75_000, label: step.exerciseName)
                let rev = await store.sync(rev: -1, plan: nil, rest: nil, sound: true).rev
                _ = await store.sync(rev: rev, plan: plan, rest: rest, sound: true)
                // Tells run.sh when to press the shutter; launch times vary a lot on CI.
                let mark = FileManager.default.temporaryDirectory.appendingPathComponent("activity-demo-end")
                try? String(Int(rest.endsAt / 1000)).write(to: mark, atomically: true, encoding: .utf8)
            }
        }
    }
}
#endif
