/// API client for the Services Manager backend.
///
/// The backend is the same Next.js app the web console uses, running on the
/// Raspberry Pi — there is no separate mobile backend. The technician signs in
/// with their username/password (`POST /api/auth/login`); the returned session
/// token is kept in the platform keychain/keystore and sent on every request as
/// `Authorization: Bearer <token>`. A 401 from any call signs the app out.
///
/// The server URL defaults to `--dart-define=SM_BASE_URL=https://services.<tailnet>.ts.net`
/// (the Pi's Tailscale HTTPS address) and can be changed on the sign-in screen.
library;

import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

class ApiConfig {
  /// Build-time default server, e.g. --dart-define=SM_BASE_URL=https://services.example-tailnet.ts.net
  static const String defaultBaseUrl = String.fromEnvironment("SM_BASE_URL", defaultValue: "http://localhost:3000");
}

class ApiException implements Exception {
  final String message;
  final int? statusCode;
  ApiException(this.message, {this.statusCode});
  @override
  String toString() => message;
}

class SignedInUser {
  final String userId;
  final String username;
  final String fullName;
  final String role;
  final bool mustChangePassword;
  SignedInUser({
    required this.userId,
    required this.username,
    required this.fullName,
    required this.role,
    required this.mustChangePassword,
  });
  factory SignedInUser.fromJson(Map<String, dynamic> j) => SignedInUser(
        userId: j["userId"] as String,
        username: j["username"] as String,
        fullName: j["fullName"] as String,
        role: j["role"] as String,
        mustChangePassword: (j["mustChangePassword"] as bool?) ?? false,
      );
}

class ApiClient {
  static const _storage = FlutterSecureStorage();
  static const _tokenKey = "sm_session_token";
  static const _baseUrlKey = "sm_base_url";

  String baseUrl = ApiConfig.defaultBaseUrl;
  String? _token;

  /// The signed-in user, or null when signed out. The app shell listens to this.
  final ValueNotifier<SignedInUser?> currentUser = ValueNotifier(null);

  /// True once [restore] has finished (so the app can show a splash until then).
  final ValueNotifier<bool> ready = ValueNotifier(false);

  Map<String, String> get _headers {
    final headers = {"content-type": "application/json"};
    if (_token != null) headers["Authorization"] = "Bearer $_token";
    return headers;
  }

  Uri _uri(String path) => Uri.parse("$baseUrl$path");

  /// Load the saved server URL and session token, and validate the token.
  Future<void> restore() async {
    try {
      baseUrl = await _storage.read(key: _baseUrlKey) ?? ApiConfig.defaultBaseUrl;
      _token = await _storage.read(key: _tokenKey);
      if (_token != null) {
        final me = await get("/api/auth/me") as Map<String, dynamic>;
        currentUser.value = SignedInUser.fromJson(me);
      }
    } catch (_) {
      // Unreachable server or expired token: fall through to the sign-in screen.
      if (currentUser.value == null) _token = null;
    } finally {
      ready.value = true;
    }
  }

  Future<SignedInUser> login(String serverUrl, String username, String password) async {
    baseUrl = serverUrl.trim().replaceAll(RegExp(r"/+$"), "");
    await _storage.write(key: _baseUrlKey, value: baseUrl);
    final http.Response res;
    try {
      res = await http.post(_uri("/api/auth/login"),
          headers: {"content-type": "application/json"},
          body: jsonEncode({"username": username.trim(), "password": password}));
    } catch (e) {
      throw ApiException("Can't reach $baseUrl. Check that Tailscale is connected on this phone and the server address is right.");
    }
    final body = await _handle(res, signOutOn401: false) as Map<String, dynamic>;
    _token = body["token"] as String;
    await _storage.write(key: _tokenKey, value: _token);
    final user = SignedInUser.fromJson(body["user"] as Map<String, dynamic>);
    currentUser.value = user;
    return user;
  }

  Future<void> changePassword(String currentPassword, String newPassword) async {
    await post("/api/auth/password", {"currentPassword": currentPassword, "newPassword": newPassword});
    final me = await get("/api/auth/me") as Map<String, dynamic>;
    currentUser.value = SignedInUser.fromJson(me);
  }

  Future<void> logout() async {
    try {
      if (_token != null) await http.post(_uri("/api/auth/logout"), headers: _headers);
    } catch (_) {
      // Signing out locally is what matters; the server session expires on its own.
    }
    await _clearSession();
  }

  Future<void> _clearSession() async {
    _token = null;
    await _storage.delete(key: _tokenKey);
    currentUser.value = null;
  }

  Future<dynamic> _handle(http.Response res, {bool signOutOn401 = true}) async {
    final body = res.body.isNotEmpty ? jsonDecode(res.body) : null;
    if (res.statusCode >= 200 && res.statusCode < 300) return body;
    if (res.statusCode == 401 && signOutOn401) await _clearSession();
    final message = (body is Map && body["error"] != null) ? body["error"] as String : "Request failed (${res.statusCode})";
    throw ApiException(message, statusCode: res.statusCode);
  }

  Future<dynamic> get(String path) async {
    final res = await http.get(_uri(path), headers: _headers);
    return _handle(res);
  }

  Future<dynamic> post(String path, Map<String, dynamic> body) async {
    final res = await http.post(_uri(path), headers: _headers, body: jsonEncode(body));
    return _handle(res);
  }

  /// Headers for loading protected images (e.g. `Image.network(url, headers: apiClient.authHeaders)`).
  Map<String, String> get authHeaders => _token == null ? {} : {"Authorization": "Bearer $_token"};

  /// Absolute URL for an API path.
  String url(String path) => "$baseUrl$path";

  /// Upload one photo as multipart/form-data to /api/photos.
  Future<dynamic> uploadPhoto({
    required List<int> bytes,
    required String filename,
    required Map<String, String> fields,
  }) async {
    final req = http.MultipartRequest("POST", _uri("/api/photos"))
      ..headers.addAll(authHeaders)
      ..fields.addAll(fields)
      ..files.add(http.MultipartFile.fromBytes("file", bytes, filename: filename));
    final streamed = await req.send().timeout(const Duration(minutes: 2));
    return _handle(await http.Response.fromStream(streamed));
  }

  Future<dynamic> patch(String path, Map<String, dynamic> body) async {
    final res = await http.patch(_uri(path), headers: _headers, body: jsonEncode(body));
    return _handle(res);
  }
}

final apiClient = ApiClient();
