using System.Buffers.Binary;

namespace UrbanGo.Incident.Api.Reports;

internal enum VideoContainer { Mp4, QuickTime, WebM }

internal static class VideoHeader
{
    internal const int ProbeBytes = 4096;

    internal static VideoContainer? Read(ReadOnlySpan<byte> header)
    {
        if (header.StartsWith(new byte[] { 0x1a, 0x45, 0xdf, 0xa3 }))
            return IsWebM(header[4..]) ? VideoContainer.WebM : null;

        while (header.Length >= 12)
        {
            var length = BinaryPrimitives.ReadUInt32BigEndian(header);
            var type = header[4..8];
            if (length < 8 || length > header.Length) return null;
            if (type.SequenceEqual("ftyp"u8) && length >= 16)
            {
                var brand = header[8..12];
                if (brand.SequenceEqual("qt  "u8)) return VideoContainer.QuickTime;
                if (brand.StartsWith("iso"u8) || brand.SequenceEqual("mp41"u8) || brand.SequenceEqual("mp42"u8) ||
                    brand.SequenceEqual("avc1"u8) || brand.SequenceEqual("dash"u8) || brand.SequenceEqual("M4V "u8))
                    return VideoContainer.Mp4;
                return null;
            }
            if (!type.SequenceEqual("free"u8) && !type.SequenceEqual("wide"u8) && !type.SequenceEqual("skip"u8)) return null;
            header = header[(int)length..];
        }
        return null;
    }

    private static bool IsWebM(ReadOnlySpan<byte> bytes)
    {
        if (!ReadVint(ref bytes, stripMarker: true, out var headerSize) || headerSize > (ulong)bytes.Length)
            return false;
        bytes = bytes[..(int)headerSize];
        var isWebM = false;
        while (!bytes.IsEmpty)
        {
            if (!ReadVint(ref bytes, stripMarker: false, out var id) ||
                !ReadVint(ref bytes, stripMarker: true, out var size) || size > (ulong)bytes.Length)
                return false;
            if (id == 0x4282)
            {
                if (isWebM || !bytes[..(int)size].SequenceEqual("webm"u8)) return false;
                isWebM = true;
            }
            bytes = bytes[(int)size..];
        }
        return isWebM;
    }

    private static bool ReadVint(ref ReadOnlySpan<byte> bytes, bool stripMarker, out ulong value)
    {
        value = 0;
        if (bytes.IsEmpty || bytes[0] == 0) return false;
        var mask = 0x80;
        var length = 1;
        while ((bytes[0] & mask) == 0) { mask >>= 1; length++; }
        if (length > bytes.Length) return false;
        value = (ulong)(stripMarker ? bytes[0] & (mask - 1) : bytes[0]);
        for (var index = 1; index < length; index++) value = (value << 8) | bytes[index];
        bytes = bytes[length..];
        return true;
    }
}
