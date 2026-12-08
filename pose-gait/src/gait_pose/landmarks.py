"""MediaPipe Pose landmark indices used by the gait pipeline (33-point model)."""

NOSE = 0
LEFT_SHOULDER, RIGHT_SHOULDER = 11, 12
LEFT_HIP, RIGHT_HIP = 23, 24
LEFT_KNEE, RIGHT_KNEE = 25, 26
LEFT_ANKLE, RIGHT_ANKLE = 27, 28
LEFT_HEEL, RIGHT_HEEL = 29, 30
LEFT_FOOT_INDEX, RIGHT_FOOT_INDEX = 31, 32

NUM_LANDMARKS = 33

SIDES = ("L", "R")
SIDE_INDEX = {
    "L": dict(shoulder=LEFT_SHOULDER, hip=LEFT_HIP, knee=LEFT_KNEE, ankle=LEFT_ANKLE,
              heel=LEFT_HEEL, toe=LEFT_FOOT_INDEX),
    "R": dict(shoulder=RIGHT_SHOULDER, hip=RIGHT_HIP, knee=RIGHT_KNEE, ankle=RIGHT_ANKLE,
              heel=RIGHT_HEEL, toe=RIGHT_FOOT_INDEX),
}

LEG_LANDMARKS = (LEFT_HIP, RIGHT_HIP, LEFT_KNEE, RIGHT_KNEE, LEFT_ANKLE, RIGHT_ANKLE,
                 LEFT_HEEL, RIGHT_HEEL, LEFT_FOOT_INDEX, RIGHT_FOOT_INDEX)

# Skeleton edges drawn on the annotated video (subset of the MediaPipe pose graph).
POSE_CONNECTIONS = (
    (11, 12), (11, 13), (13, 15), (12, 14), (14, 16),
    (11, 23), (12, 24), (23, 24),
    (23, 25), (25, 27), (27, 29), (29, 31), (27, 31),
    (24, 26), (26, 28), (28, 30), (30, 32), (28, 32),
    (0, 11), (0, 12),
)
LEFT_POINTS = {11, 13, 15, 23, 25, 27, 29, 31}
RIGHT_POINTS = {12, 14, 16, 24, 26, 28, 30, 32}
