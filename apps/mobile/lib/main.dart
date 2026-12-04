import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import 'src/api_client.dart';
import 'src/auth/session.dart';
import 'src/models.dart';
import 'src/screens/results_screen.dart' show UrlOpener;
import 'src/screens/shell.dart';
import 'src/theme.dart';

void main() => runApp(LumeApp());

Future<bool> _launchExternal(Uri uri) => launchUrl(uri, mode: LaunchMode.externalApplication);

class LumeApp extends StatelessWidget {
  LumeApp({Key? key, ApiClient? api, UrlOpener? openUrl, SelectedAddress? initialAddress, Session? session})
      : this._(key, api ?? ApiClient(), openUrl, initialAddress, session);

  LumeApp._(Key? key, this.api, UrlOpener? openUrl, SelectedAddress? initialAddress, Session? session)
      : openUrl = openUrl ?? _launchExternal,
        address = ValueNotifier<SelectedAddress?>(initialAddress),
        session = (session ?? Session(api: api))..restore(),
        super(key: key);

  final ApiClient api;

  /// Conta do usuário. Buscar e contatar não exigem login.
  final Session session;
  final UrlOpener openUrl;

  /// Endereço escolhido para a busca (estado global simples do MVP).
  final ValueNotifier<SelectedAddress?> address;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'L.U.M.E.',
      debugShowCheckedModeBanner: false,
      theme: buildLumeTheme(),
      home: AppShell(api: api, address: address, openUrl: openUrl, session: session),
    );
  }
}
