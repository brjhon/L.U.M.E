import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../api_client.dart';

/// Usuário logado (GET /v1/me).
class Me {
  const Me({required this.id, required this.name, this.email, this.phone, required this.role});

  final String id;
  final String name;
  final String? email;
  final String? phone;
  final String role;

  factory Me.fromJson(Map<String, dynamic> j) => Me(
        id: j['id'] as String,
        name: j['name'] as String,
        email: j['email'] as String?,
        phone: j['phone'] as String?,
        role: j['role'] as String,
      );
}

/// Onde o refresh token fica guardado entre aberturas do app.
abstract class TokenStore {
  Future<String?> read();
  Future<void> write(String refreshToken);
  Future<void> clear();
}

/// Keychain no iPhone, Keystore no Android: o token não fica em texto puro no aparelho.
class SecureTokenStore implements TokenStore {
  SecureTokenStore([FlutterSecureStorage? storage]) : _storage = storage ?? const FlutterSecureStorage();

  static const _key = 'lume.refreshToken';
  final FlutterSecureStorage _storage;

  @override
  Future<String?> read() => _storage.read(key: _key);
  @override
  Future<void> write(String refreshToken) => _storage.write(key: _key, value: refreshToken);
  @override
  Future<void> clear() => _storage.delete(key: _key);
}

/// Para testes.
class MemoryTokenStore implements TokenStore {
  MemoryTokenStore([this.value]);
  String? value;
  @override
  Future<String?> read() async => value;
  @override
  Future<void> write(String refreshToken) async => value = refreshToken;
  @override
  Future<void> clear() async => value = null;
}

/// Sessão do usuário: login, cadastro, renovação e saída.
///
/// O token de acesso fica só na memória; o refresh token, no [TokenStore].
/// A API troca o refresh token a cada renovação e encerra a sessão se um token antigo
/// for reapresentado. Por isso só existe UMA renovação em andamento por vez
/// ([_refreshing]): requisições simultâneas que recebem 401 esperam a mesma.
class Session extends ChangeNotifier {
  Session({required this.api, TokenStore? store}) : _store = store ?? SecureTokenStore();

  final ApiClient api;
  final TokenStore _store;

  Me? _me;
  String? _accessToken;
  Future<bool>? _refreshing;
  bool _restored = false;

  Me? get me => _me;
  bool get isLoggedIn => _me != null;

  /// Já tentou recuperar a sessão salva (para não piscar a tela de login à toa).
  bool get restored => _restored;

  /// Na abertura do app: recupera a sessão salva, se houver.
  Future<void> restore() async {
    try {
      if (await _store.read() != null) await _refresh();
    } catch (_) {
      // Sem internet na abertura: segue deslogado, o token salvo continua lá.
    } finally {
      _restored = true;
      notifyListeners();
    }
  }

  Future<void> login(String email, String password) async =>
      _apply(await api.postJson('/auth/login', {'email': email, 'password': password}));

  Future<void> register({required String name, required String email, required String password}) async =>
      _apply(await api.postJson('/auth/register', {'name': name, 'email': email, 'password': password}));

  Future<void> logout() async {
    final token = await _store.read();
    await _clear();
    if (token != null) {
      // Melhor esforço: mesmo sem internet, o aparelho já esqueceu a sessão.
      try {
        await api.postJson('/auth/logout', {'refreshToken': token});
      } catch (_) {}
    }
  }

  /// Exclui a conta na API (exige a senha) e limpa a sessão do aparelho.
  Future<void> deleteAccount(String password) async {
    await authorized((token) => api.send('DELETE', '/me', body: {'password': password}, token: token));
    await _clear();
  }

  /// Executa uma chamada autenticada; se o token de acesso venceu, renova uma vez e repete.
  Future<T> authorized<T>(Future<T> Function(String accessToken) call) async {
    var token = _accessToken;
    if (token == null) {
      if (!await _refresh()) throw ApiException(401, 'Entre na sua conta para continuar');
      token = _accessToken!;
    }
    try {
      return await call(token);
    } on ApiException catch (e) {
      if (e.statusCode != 401) rethrow;
      if (!await _refresh()) rethrow;
      return call(_accessToken!);
    }
  }

  Future<bool> _refresh() => _refreshing ??= _doRefresh().whenComplete(() => _refreshing = null);

  Future<bool> _doRefresh() async {
    final token = await _store.read();
    if (token == null) return false;
    try {
      _apply(await api.postJson('/auth/refresh', {'refreshToken': token}));
      return true;
    } on ApiException catch (e) {
      // 401: sessão encerrada no servidor (logout, troca de senha, conta bloqueada).
      if (e.statusCode == 401) await _clear();
      return false;
    }
  }

  void _apply(dynamic json) {
    final body = json as Map<String, dynamic>;
    _accessToken = body['accessToken'] as String;
    _me = Me.fromJson(body['user'] as Map<String, dynamic>);
    unawaited(_store.write(body['refreshToken'] as String));
    notifyListeners();
  }

  Future<void> _clear() async {
    _accessToken = null;
    _me = null;
    await _store.clear();
    notifyListeners();
  }
}
