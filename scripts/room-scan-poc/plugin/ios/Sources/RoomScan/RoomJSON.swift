import Capacitor
import RoomPlan
import simd

/// The scanned room as plain numbers in metres, in our own shape, so that the page
/// does not depend on how Apple stores a room. Never the camera's pictures.
enum RoomJSON {
    static func from(_ room: CapturedRoom) -> JSObject {
        [
            "walls": room.walls.map(surface),
            "doors": room.doors.map(surface),
            "windows": room.windows.map(surface),
            "openings": room.openings.map(surface),
            "objects": room.objects.map { object in
                part(
                    String(describing: object.category), object.confidence, object.dimensions,
                    object.transform)
            }
        ]
    }

    private static func surface(_ surface: CapturedRoom.Surface) -> JSObject {
        var json = part(
            String(describing: surface.category), surface.confidence, surface.dimensions,
            surface.transform)
        json["curved"] = surface.curve != nil
        return json
    }

    /// x and z lie on the floor and y points up. `along` is the way the width runs.
    private static func part(
        _ kind: String, _ confidence: CapturedRoom.Confidence, _ size: simd_float3,
        _ transform: simd_float4x4
    ) -> JSObject {
        let along = transform.columns.0
        let centre = transform.columns.3
        return [
            "kind": kind,
            "confidence": String(describing: confidence),
            "width": Double(size.x),
            "height": Double(size.y),
            "depth": Double(size.z),
            "centre": [Double(centre.x), Double(centre.y), Double(centre.z)],
            "along": [Double(along.x), Double(along.z)]
        ]
    }
}
