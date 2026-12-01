/// API client for the Services Manager backend.
///
/// The backend is the same Next.js app deployed as a Snowflake App Runtime
/// service that the web console uses — there is no separate mobile backend.
/// Two auth modes:
///   - Local dev: no auth header, matches the Next.js app's local-dev fallback
///     (Snowflake identity comes from the machine's local `snow` CLI connection).
///   - Deployed: every request carries an Authorization header of the form
///     `Snowflake Token="..."` with the PAT value,
///     a Snowflake Programmatic Access Token scoped to this demo's technician
///     persona. This is the documented pattern for external clients calling an
///     SPCS/Application Service endpoint directly (see Snowflake's PAT docs and
///     SPCS Tutorial 8) — the same mechanism a browser session uses under the
///     hood, just for a non-browser client.
library;

import 'dart:convert';
import 'package:http/http.dart' as http;

class ApiConfig {
  /// The real, running deployed app (via `snow app deploy`).
  static const String deployedBaseUrl = "https://nofmn2pb-sfsenorthamerica-tboon-aws2.snowflakecomputing.app";

  /// Local dev base URL. iOS Simulator can reach the host machine's localhost
  /// directly; Android emulator would need 10.0.2.2 instead.
  static const String localDevBaseUrl = "http://localhost:3000";

  /// Local dev is the default. Pass --dart-define=SM_USE_DEPLOYED=true to
  /// point at the real deployed app instead (see mobile/README.md).
  static const bool useDeployed = bool.fromEnvironment("SM_USE_DEPLOYED", defaultValue: false);

  /// The PAT for the demo technician persona. Empty in source control — set at
  /// runtime via `--dart-define=SM_PAT=...` (see mobile/README.md). Never commit
  /// a real token value here.
  static const String pat = String.fromEnvironment("SM_PAT", defaultValue: "");

  static String get baseUrl => useDeployed ? deployedBaseUrl : localDevBaseUrl;
  static bool get isDeployed => useDeployed;
}

class ApiException implements Exception {
  final String message;
  final int? statusCode;
  ApiException(this.message, {this.statusCode});
  @override
  String toString() => message;
}

class ApiClient {
  Map<String, String> get _headers {
    final headers = {"content-type": "application/json"};
    if (ApiConfig.isDeployed && ApiConfig.pat.isNotEmpty) {
      headers["Authorization"] = 'Snowflake Token="${ApiConfig.pat}"';
    }
    return headers;
  }

  Future<dynamic> _handle(http.Response res) async {
    final body = res.body.isNotEmpty ? jsonDecode(res.body) : null;
    if (res.statusCode >= 200 && res.statusCode < 300) return body;
    final message = (body is Map && body["error"] != null) ? body["error"] as String : "Request failed (${res.statusCode})";
    throw ApiException(message, statusCode: res.statusCode);
  }

  Future<dynamic> get(String path) async {
    final res = await http.get(Uri.parse("${ApiConfig.baseUrl}$path"), headers: _headers);
    return _handle(res);
  }

  Future<dynamic> post(String path, Map<String, dynamic> body) async {
    final res = await http.post(Uri.parse("${ApiConfig.baseUrl}$path"), headers: _headers, body: jsonEncode(body));
    return _handle(res);
  }

  Future<dynamic> patch(String path, Map<String, dynamic> body) async {
    final res = await http.patch(Uri.parse("${ApiConfig.baseUrl}$path"), headers: _headers, body: jsonEncode(body));
    return _handle(res);
  }
}

final apiClient = ApiClient();
