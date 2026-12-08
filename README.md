# Gait Tracker

Below is a **clinically sensible, deployable iOS architecture with real Swift code** that uses **HealthKit + Core Motion** to measure walking speed, cadence, step length, steadiness, balance proxies, and asymmetry, while respecting all the constraints you listed.

This is written so you can **ship it as an iPhone app** (Xcode + SwiftUI or UIKit). I’ll also show **where OpenCap fits** as an optional advanced layer.

---

## 1. What iOS can do natively (important boundary)

**iPhone (HealthKit + Core Motion) can reliably provide:**

* Walking speed (HKWalkingSpeed)
* Step length (HKStepLength)
* Cadence (HKWalkingStepLength + steps/time)
* Walking asymmetry (HKWalkingAsymmetryPercentage)
* Six-minute walk distance (Apple Watch native, or manual)
* Stair ascent/descent speed (Apple Watch only)

**iPhone alone cannot directly give:**

* True balance or stability scores
  These must be **derived** from:
* Accelerometer variance
* Gait regularity
* Step-to-step variability

That’s what we compute ourselves.

---

## 2. App permissions (Info.plist)

Add:

```xml
<key>NSHealthShareUsageDescription</key>
<string>This app analyzes walking and gait metrics.</string>
<key>NSMotionUsageDescription</key>
<string>This app uses motion data to assess gait stability.</string>
```

Enable **HealthKit** and **Motion** in Xcode Capabilities.

---

## 3. HealthKit setup and authorization

```swift
import HealthKit

final class HealthKitManager {
    static let shared = HealthKitManager()
    let store = HKHealthStore()

    let readTypes: Set<HKObjectType> = [
        HKObjectType.quantityType(forIdentifier: .walkingSpeed)!,
        HKObjectType.quantityType(forIdentifier: .stepLength)!,
        HKObjectType.quantityType(forIdentifier: .walkingAsymmetryPercentage)!,
        HKObjectType.quantityType(forIdentifier: .walkingCadence)!,
        HKObjectType.quantityType(forIdentifier: .sixMinuteWalkTestDistance)!,
        HKObjectType.characteristicType(forIdentifier: .dateOfBirth)!,
        HKObjectType.quantityType(forIdentifier: .height)!
    ]

    func requestAuthorization(completion: @escaping (Bool) -> Void) {
        store.requestAuthorization(toShare: [], read: readTypes) { success, _ in
            completion(success)
        }
    }
}
```

---

## 4. Query walking speed and step length (HealthKit)

```swift
func fetchWalkingSpeed(days: Int = 1,
                       completion: @escaping ([HKQuantitySample]) -> Void) {

    let type = HKQuantityType.quantityType(forIdentifier: .walkingSpeed)!
    let start = Calendar.current.date(byAdding: .day, value: -days, to: Date())!
    let predicate = HKQuery.predicateForSamples(withStart: start, end: Date())

    let query = HKSampleQuery(type: type,
                              predicate: predicate,
                              limit: HKObjectQueryNoLimit,
                              sortDescriptors: nil) { _, samples, _ in
        completion(samples as? [HKQuantitySample] ?? [])
    }

    HealthKitManager.shared.store.execute(query)
}
```

Convert to meters/second:

```swift
let mps = HKUnit.meter().unitDivided(by: HKUnit.second())
let speed = sample.quantity.doubleValue(for: mps)
```

---

## 5. Step length samples

```swift
let meters = HKUnit.meter()

let stepLength = sample.quantity.doubleValue(for: meters)
```

iOS will automatically give **10–30 samples/day** when:

* Phone near waist
* Flat ground
* Wheelchair mode OFF
* Height set correctly

You don’t need to compute step length manually unless HealthKit is unavailable.

---

## 6. Cadence (steps/min)

HealthKit gives cadence directly:

```swift
let cadenceType = HKQuantityType.quantityType(forIdentifier: .walkingCadence)!
let stepsPerMinute = sample.quantity.doubleValue(for: HKUnit.count().unitDivided(by: .minute()))
```

Fallback if needed:

```swift
cadence = steps / durationMinutes
```

---

## 7. Real gait stability & balance proxy (Core Motion)

This is where your **clinical value** comes in.

```swift
import CoreMotion

final class GaitMotionAnalyzer {
    private let motion = CMMotionManager()
    private var accelData: [CMAcceleration] = []

    func start() {
        motion.accelerometerUpdateInterval = 1.0 / 100.0
        motion.startAccelerometerUpdates(to: .main) { data, _ in
            if let a = data?.acceleration {
                self.accelData.append(a)
            }
        }
    }

    func stop() -> GaitStabilityResult {
        motion.stopAccelerometerUpdates()
        return computeStability()
    }

    private func computeStability() -> GaitStabilityResult {
        let vertical = accelData.map { $0.z }
        let variance = vertical.variance()
        let rms = sqrt(variance)

        return GaitStabilityResult(
            verticalRMS: rms,
            steadinessScore: max(0, 1.0 - rms)
        )
    }
}
```

```swift
struct GaitStabilityResult {
    let verticalRMS: Double
    let steadinessScore: Double // 0–1
}
```

Lower RMS = better stability.

---

## 8. Step-to-step variability (clinical gait marker)

```swift
func stepLengthCV(_ steps: [Double]) -> Double {
    let mean = steps.reduce(0,+) / Double(steps.count)
    let sd = sqrt(steps.map { pow($0 - mean, 2) }.reduce(0,+) / Double(steps.count))
    return sd / mean
}
```

High CV = poor gait consistency.

---

## 9. Walking asymmetry (HealthKit)

```swift
let percentage = HKUnit.percent()
let asymmetry = sample.quantity.doubleValue(for: percentage)
```

Clinically:

* <5% normal
* > 10% concerning

---

## 10. Six-Minute Walk Test (manual or Apple Watch)

If Watch data exists:

```swift
HKQuantityType.quantityType(forIdentifier: .sixMinuteWalkTestDistance)
```

Manual iPhone test:

* Start timer
* Integrate walking speed × time
* Save as HKQuantitySample

---

## 11. Composite gait report (what clinicians want)

```swift
struct GaitReport {
    let speed: Double
    let cadence: Double
    let meanStepLength: Double
    let stepVariabilityCV: Double
    let asymmetry: Double
    let steadinessScore: Double
}
```

---

## 12. Where OpenCap fits (advanced, optional)

Use **OpenCap** when you want:

* 3D joint kinematics
* Hip–knee–ankle angles
* Pelvic drop
* True balance metrics

**Pipeline:**

1. Record synchronized front + side videos (two phones)
2. Upload to OpenCap backend
3. Retrieve kinematics
4. Fuse with HealthKit metrics

Your app can:

* Launch recording
* Upload videos
* Display processed gait graphs

This keeps your **iPhone app lightweight** while offering research-grade analysis when needed.

---

## 13. Deployment notes (important)

* iPhone 8 or later required
* Wheelchair status must be OFF
* Height must be current
* Phone must be near waist
* Flat, unobstructed walking

---

## 14. Regulatory note (do not skip)

Include disclaimer:

> This app provides gait metrics for informational purposes only and does not diagnose medical conditions.

---

## 15. What I can do next for you



* Convert this into **SwiftUI screens**
* Build a **clinical gait PDF report**
* Add **abnormality thresholds**
* Design a **six-minute walk test UI**
* Integrate **OpenCap API calls**
* Help with **FDA / CE clinical wording**

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://gait-metrics.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/0fe1208b-35d7-49b2-9725-902a9d179cc9).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```

## Video gait analysis (Python)

`pose-gait/` contains a separate Python tool. It takes a side-view walking
video and produces an annotated MP4, a metrics JSON file and a per-frame CSV,
using MediaPipe Pose Landmarker Heavy, OpenCV, NumPy and FFmpeg. Measurements
are calibrated to centimetres. See [pose-gait/README.md](pose-gait/README.md).
