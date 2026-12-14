# Extra CA certificates

Networks with a TLS-inspecting proxy re-sign HTTPS traffic with their own root CA. The host trusts it,
the container does not, so downloads during the container build fail (for example the GitHub CLI
feature with `wget` exit code 5, "certificate ... doesn't have a known issuer").

Put the proxy's root CA certificates here as PEM files with the extension `.crt`. They are git-ignored.
The Dockerfile adds them to the system trust store and points Node.js and pip at it. Without files here
the build is unchanged.

Export the root CAs from the Windows certificate store (PowerShell on the host, adjust the filter):

```powershell
Get-ChildItem Cert:\LocalMachine\Root |
  Where-Object { $_.Subject -match 'YOUR-PROXY-CA' -and $_.NotAfter -gt (Get-Date) } |
  ForEach-Object {
    $pem = "-----BEGIN CERTIFICATE-----`n" +
      [Convert]::ToBase64String($_.RawData, 'InsertLineBreaks') + "`n-----END CERTIFICATE-----`n"
    [IO.File]::WriteAllText(".devcontainer\certs\$($_.Thumbprint).crt", $pem.Replace("`r`n", "`n"))
  }
```

Then run **Dev Containers: Rebuild Container**.
