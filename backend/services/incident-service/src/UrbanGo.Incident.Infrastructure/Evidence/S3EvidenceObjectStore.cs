using System.Net;
using System.Xml;
using System.Xml.Linq;
using Amazon;
using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;
using Microsoft.Extensions.Logging;
using UrbanGo.Incident.Application.Reports;

namespace UrbanGo.Incident.Infrastructure.Evidence;

public sealed class S3EvidenceObjectStore(string? endpoint, string? accessKey, string? secretKey, string bucket,
    ILogger<S3EvidenceObjectStore> logger)
    : IEvidenceObjectStore, IDisposable
{
    private readonly SemaphoreSlim bucketLock = new(1, 1);
    private readonly Lazy<AmazonS3Client?> client = new(() =>
        string.IsNullOrWhiteSpace(endpoint) || string.IsNullOrWhiteSpace(accessKey) || string.IsNullOrWhiteSpace(secretKey)
            ? null
            : new AmazonS3Client(accessKey, secretKey, new AmazonS3Config
            {
                ServiceURL = endpoint,
                AuthenticationRegion = RegionEndpoint.USEast1.SystemName,
                ForcePathStyle = true,
                MaxErrorRetry = 0,
                RequestChecksumCalculation = RequestChecksumCalculation.WHEN_REQUIRED
            }));
    private bool bucketReady;

    public Task PutAsync(string key, string mimeType, byte[] content, CancellationToken cancellationToken) =>
        ExecuteAsync(async (s3, token) =>
        {
            using var stream = new MemoryStream(content, writable: false);
            await s3.PutObjectAsync(new PutObjectRequest
            {
                BucketName = bucket, Key = key, ContentType = mimeType, InputStream = stream, UseChunkEncoding = false
            }, token);
            return true;
        }, cancellationToken);

    public Task<byte[]> GetAsync(string key, int size, CancellationToken cancellationToken) =>
        ExecuteAsync(async (s3, token) =>
        {
            using var result = await s3.GetObjectAsync(bucket, key, token);
            if (result.ContentLength != size) throw new EvidenceStorageException();
            var content = new byte[size];
            await result.ResponseStream.ReadExactlyAsync(content, token);
            return content;
        }, cancellationToken);

    public Task DeleteAsync(string key, CancellationToken cancellationToken) =>
        ExecuteAsync(async (s3, token) =>
        {
            await s3.DeleteObjectAsync(bucket, key, token);
            return true;
        }, cancellationToken);

    private async Task<T> ExecuteAsync<T>(Func<AmazonS3Client, CancellationToken, Task<T>> operation, CancellationToken caller)
    {
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(caller);
        deadline.CancelAfter(TimeSpan.FromSeconds(15));
        try
        {
            var s3 = client.Value;
            if (s3 is null)
            {
                logger.LogWarning("Evidence storage endpoint or credentials are missing.");
                throw new EvidenceStorageException();
            }
            await EnsureBucketAsync(s3, deadline.Token);
            return await operation(s3, deadline.Token);
        }
        catch (OperationCanceledException) when (!caller.IsCancellationRequested)
        {
            logger.LogWarning("The evidence storage request timed out.");
            throw new EvidenceStorageException();
        }
        catch (AmazonServiceException error)
        {
            logger.LogWarning("Evidence storage returned HTTP {StatusCode} with S3 code {ErrorCode}.",
                (int)error.StatusCode, error.ErrorCode);
            throw new EvidenceStorageException();
        }
        catch (Exception error) when (error is AmazonClientException or HttpRequestException or IOException)
        {
            logger.LogWarning("The evidence storage request failed with {ExceptionType} ({CauseType}).",
                error.GetType().Name, error.InnerException?.GetType().Name);
            throw new EvidenceStorageException();
        }
    }

    private async Task EnsureBucketAsync(AmazonS3Client s3, CancellationToken cancellationToken)
    {
        await bucketLock.WaitAsync(cancellationToken);
        try
        {
            if (bucketReady) return;
            try { await s3.GetBucketLocationAsync(bucket, cancellationToken); }
            catch (AmazonS3Exception error) when (error.StatusCode == HttpStatusCode.NotFound)
            {
                try { await s3.PutBucketAsync(new PutBucketRequest { BucketName = bucket }, cancellationToken); }
                catch (AmazonS3Exception race) when (race.ErrorCode == "BucketAlreadyOwnedByYou") { }
            }

            // The dedicated bucket must have no bucket policy granting external access.
            try
            {
                var policy = await s3.GetBucketPolicyAsync(new GetBucketPolicyRequest { BucketName = bucket }, cancellationToken);
                if (!HasNoBucketPolicy(policy))
                {
                    logger.LogWarning("Incident could not confirm that the evidence bucket has no bucket policy.");
                    throw new EvidenceStorageException();
                }
            }
            catch (AmazonS3Exception error) when (error.ErrorCode == "NoSuchBucketPolicy") { }

            bucketReady = true;
        }
        finally { bucketLock.Release(); }
    }

    private static bool HasNoBucketPolicy(GetBucketPolicyResponse response)
    {
        if (response.HttpStatusCode == HttpStatusCode.OK) return string.IsNullOrWhiteSpace(response.Policy);
        if (response.HttpStatusCode != HttpStatusCode.NotFound || string.IsNullOrWhiteSpace(response.Policy)) return false;

        // With MinIO, the SDK can return the S3 error XML as the policy instead of raising an exception.
        try
        {
            var root = XElement.Parse(response.Policy);
            return root.Name == "Error" && (string?)root.Element("Code") == "NoSuchBucketPolicy";
        }
        catch (XmlException) { return false; }
    }

    public void Dispose()
    {
        if (client.IsValueCreated) client.Value?.Dispose();
        bucketLock.Dispose();
    }
}
