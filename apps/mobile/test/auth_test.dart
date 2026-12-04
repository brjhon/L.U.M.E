import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:lume/main.dart';
import 'package:lume/src/api_client.dart';
import 'package:lume/src/auth/session.dart';
import 'package:material_ui/material_ui.dart';

/// API de autenticação falsa com as mesmas regras da real:
/// refresh token rotativo, e reapresentar um token já trocado derruba a sessão.
class FakeAuthServer {
  static const password = 'senha-bem-longa-123';
  int _seq = 0;
  final validRefresh = <String>{};
  final usedRefresh = <String>{};
  final validAccess = <String>{};
  int refreshCalls = 0;
  bool deleted = false;
  final requests = <http.Request>[];

  Map<String, Object?> _session() {
    final n = ++_seq;
    validAccess.add('access-$n');
    validRefresh.add('refresh-$n');
    return {
      'accessToken': 'access-$n',
      'expiresIn': 900,
      'refreshToken': 'refresh-$n',
      'refreshTokenExpiresAt': '2030-01-01T00:00:00Z',
      'user': {
        'id': 'u1',
        'name': 'Maria Souza',
        'email': 'maria@exemplo.com.br',
        'phone': null,
        'role': 'USER',
        'createdAt': '2026-01-01T00:00:00Z',
      },
    };
  }

  /// Simula o token de acesso vencendo.
  void expireAccessTokens() => validAccess.clear();

  http.Response _json(int status, Object body) =>
      http.Response(jsonEncode(body), status, headers: {'content-type': 'application/json; charset=utf-8'});
  http.Response _unauthorized(String msg) => _json(401, {'statusCode': 401, 'message': msg});

  MockClient get client => MockClient((req) async {
        requests.add(req);
        final body = req.body.isEmpty ? <String, dynamic>{} : jsonDecode(req.body) as Map<String, dynamic>;
        final auth = req.headers['authorization']?.replaceFirst('Bearer ', '');
        switch ('${req.method} ${req.url.path}') {
          case 'POST /v1/auth/login':
            if (deleted || body['password'] != password) return _unauthorized('E-mail ou senha incorretos');
            return _json(200, _session());
          case 'POST /v1/auth/register':
            return _json(201, _session());
          case 'POST /v1/auth/refresh':
            refreshCalls++;
            final t = body['refreshToken'] as String;
            if (usedRefresh.contains(t)) {
              validRefresh.clear(); // reuso: família inteira revogada
              return _unauthorized('Sessão encerrada');
            }
            if (!validRefresh.remove(t)) return _unauthorized('Sessão inválida');
            usedRefresh.add(t);
            await Future<void>.delayed(const Duration(milliseconds: 10));
            return _json(200, _session());
          case 'POST /v1/auth/logout':
            validRefresh.remove(body['refreshToken']);
            return http.Response('', 204);
          case 'GET /v1/me':
            if (!validAccess.contains(auth)) return _unauthorized('Token inválido ou expirado');
            return _json(200, _session()['user']!);
          case 'DELETE /v1/me':
            if (!validAccess.contains(auth)) return _unauthorized('Token inválido ou expirado');
            if (body['password'] != password) return _unauthorized('Senha incorreta');
            deleted = true;
            validAccess.clear();
            validRefresh.clear();
            return http.Response('', 204);
          case 'GET /v1/categories':
            return _json(200, <Object>[]);
          default:
            return _json(404, {'statusCode': 404, 'message': 'x'});
        }
      });
}

void main() {
  late FakeAuthServer server;
  late ApiClient api;
  setUp(() {
    server = FakeAuthServer();
    api = ApiClient(baseUrl: 'http://t', client: server.client);
  });

  Future<Map<String, dynamic>> getMe(Session s) =>
      s.authorized((t) async => (await api.send('GET', '/me', token: t)) as Map<String, dynamic>);

  group('Session', () {
    test('login guarda só o refresh token no armazenamento seguro', () async {
      final store = MemoryTokenStore();
      final s = Session(api: api, store: store);
      await s.login('maria@exemplo.com.br', FakeAuthServer.password);
      expect(s.isLoggedIn, isTrue);
      expect(s.me!.name, 'Maria Souza');
      expect(store.value, startsWith('refresh-'));
    });

    test('abrir o app recupera a sessão salva e troca o refresh token', () async {
      final store = MemoryTokenStore();
      await Session(api: api, store: store).login('maria@exemplo.com.br', FakeAuthServer.password);
      final saved = store.value;

      final reopened = Session(api: api, store: store);
      await reopened.restore();
      expect(reopened.isLoggedIn, isTrue);
      expect(store.value, isNot(saved));
    });

    test('token de acesso vencido: renova uma vez e repete a chamada', () async {
      final s = Session(api: api, store: MemoryTokenStore());
      await s.login('maria@exemplo.com.br', FakeAuthServer.password);
      server.expireAccessTokens();
      expect((await getMe(s))['name'], 'Maria Souza');
      expect(server.refreshCalls, 1);
    });

    test('várias chamadas com token vencido disparam UMA renovação (senão a API veria reuso)', () async {
      final s = Session(api: api, store: MemoryTokenStore());
      await s.login('maria@exemplo.com.br', FakeAuthServer.password);
      server.expireAccessTokens();
      final results = await Future.wait([getMe(s), getMe(s), getMe(s), getMe(s)]);
      expect(results, everyElement(containsPair('name', 'Maria Souza')));
      expect(server.refreshCalls, 1);
      expect(s.isLoggedIn, isTrue);
    });

    test('sessão encerrada no servidor: o app desloga e esquece o token', () async {
      final store = MemoryTokenStore();
      final s = Session(api: api, store: store);
      await s.login('maria@exemplo.com.br', FakeAuthServer.password);
      server
        ..validRefresh.clear()
        ..expireAccessTokens();
      await expectLater(getMe(s), throwsA(isA<ApiException>()));
      expect(s.isLoggedIn, isFalse);
      expect(store.value, isNull);
    });

    test('sem internet na abertura: continua deslogado, mas guarda o token para depois', () async {
      final store = MemoryTokenStore('refresh-antigo');
      final offline = ApiClient(baseUrl: 'http://t', client: MockClient((_) => throw Exception('offline')));
      final s = Session(api: offline, store: store);
      await s.restore();
      expect(s.restored, isTrue);
      expect(s.isLoggedIn, isFalse);
      expect(store.value, 'refresh-antigo');
    });

    test('sair esquece a sessão e avisa a API', () async {
      final store = MemoryTokenStore();
      final s = Session(api: api, store: store);
      await s.login('maria@exemplo.com.br', FakeAuthServer.password);
      await s.logout();
      expect(s.isLoggedIn, isFalse);
      expect(store.value, isNull);
      expect(server.requests.any((r) => r.url.path == '/v1/auth/logout'), isTrue);
    });
  });

  group('Telas', () {
    Future<Session> openProfile(WidgetTester tester, {bool loggedIn = false}) async {
      final session = Session(api: api, store: MemoryTokenStore());
      if (loggedIn) await session.login('maria@exemplo.com.br', FakeAuthServer.password);
      await tester.pumpWidget(LumeApp(api: api, session: session));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Perfil'));
      await tester.pumpAndSettle();
      return session;
    }

    testWidgets('perfil sem login oferece entrar; login abre a conta', (tester) async {
      final session = await openProfile(tester);
      expect(find.byKey(const Key('profile-login')), findsOneWidget);

      await tester.tap(find.byKey(const Key('profile-login')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('auth-email')), 'Maria@Exemplo.com.br ');
      await tester.enterText(find.byKey(const Key('auth-password')), 'senha-errada-000');
      await tester.tap(find.byKey(const Key('auth-submit')));
      await tester.pumpAndSettle();
      expect(find.text('E-mail ou senha incorretos'), findsOneWidget);

      await tester.enterText(find.byKey(const Key('auth-password')), FakeAuthServer.password);
      await tester.tap(find.byKey(const Key('auth-submit')));
      await tester.pumpAndSettle();
      expect(session.isLoggedIn, isTrue);
      expect(find.byKey(const Key('profile-name')), findsOneWidget);
      final login = server.requests.lastWhere((r) => r.url.path == '/v1/auth/login');
      expect(jsonDecode(login.body)['email'], 'maria@exemplo.com.br'); // normalizado

      await tester.tap(find.byKey(const Key('profile-logout')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('profile-login')), findsOneWidget);
    });

    testWidgets('cadastro valida nome, e-mail e senha antes de enviar', (tester) async {
      await openProfile(tester);
      await tester.tap(find.byKey(const Key('profile-register')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('auth-email')), 'nao-e-email');
      await tester.enterText(find.byKey(const Key('auth-password')), 'curta');
      await tester.tap(find.byKey(const Key('auth-submit')));
      await tester.pumpAndSettle();
      expect(find.text('Informe seu nome'), findsOneWidget);
      expect(find.text('E-mail inválido'), findsOneWidget);
      expect(find.text('Mínimo de 10 caracteres'), findsOneWidget);
      expect(server.requests.where((r) => r.url.path == '/v1/auth/register'), isEmpty);
    });

    testWidgets('excluir conta pede a senha e desloga', (tester) async {
      final session = await openProfile(tester, loggedIn: true);
      await tester.tap(find.byKey(const Key('profile-delete')));
      await tester.pumpAndSettle();
      expect(find.text('Excluir conta?'), findsOneWidget);

      await tester.tap(find.byKey(const Key('delete-confirm')));
      await tester.pumpAndSettle();
      expect(find.text('Digite sua senha para confirmar'), findsOneWidget);

      await tester.enterText(find.byKey(const Key('delete-password')), 'senha-errada-000');
      await tester.tap(find.byKey(const Key('delete-confirm')));
      await tester.pumpAndSettle();
      expect(find.text('Senha incorreta'), findsOneWidget);
      expect(server.deleted, isFalse);

      await tester.enterText(find.byKey(const Key('delete-password')), FakeAuthServer.password);
      await tester.tap(find.byKey(const Key('delete-confirm')));
      await tester.pumpAndSettle();
      expect(server.deleted, isTrue);
      expect(session.isLoggedIn, isFalse);
      expect(find.text('Sua conta foi excluída.'), findsOneWidget);
      expect(find.byKey(const Key('profile-login')), findsOneWidget);
    });
  });
}
