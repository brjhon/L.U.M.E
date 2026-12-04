import 'package:material_ui/material_ui.dart';

import '../api_client.dart';
import '../auth/session.dart';
import '../theme.dart';
import '../widgets/brand.dart';
import 'auth_screen.dart';

/// Aba Perfil: entrar/criar conta, ou os dados da conta com sair e excluir.
class ProfileScreen extends StatelessWidget {
  const ProfileScreen({super.key, required this.session});

  final Session session;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: session,
      builder: (context, _) => Column(
        children: [
          const NavyHeader(
            padding: EdgeInsets.fromLTRB(20, 14, 20, 18),
            child: Center(
              child: Text('Perfil', style: TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w700)),
            ),
          ),
          Expanded(
            child: !session.restored
                ? const Center(child: CircularProgressIndicator())
                : session.isLoggedIn
                    ? _LoggedIn(session: session)
                    : _LoggedOut(session: session),
          ),
        ],
      ),
    );
  }
}

class _LoggedOut extends StatelessWidget {
  const _LoggedOut({required this.session});
  final Session session;

  void _open(BuildContext context, {required bool register}) => Navigator.of(context).push(
        MaterialPageRoute<bool>(builder: (_) => AuthScreen(session: session, startWithRegister: register)),
      );

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        const EmptyState(
          icon: Icons.person_outline,
          title: 'Entre na sua conta',
          message: 'Para salvar favoritos e participar da comunidade do seu condomínio. '
              'Buscar e contatar continua livre, sem conta.',
        ),
        FilledButton(
          key: const Key('profile-login'),
          onPressed: () => _open(context, register: false),
          child: const Text('Entrar'),
        ),
        const SizedBox(height: 12),
        OutlinedButton(
          key: const Key('profile-register'),
          style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(52)),
          onPressed: () => _open(context, register: true),
          child: const Text('Criar conta'),
        ),
      ],
    );
  }
}

class _LoggedIn extends StatelessWidget {
  const _LoggedIn({required this.session});
  final Session session;

  @override
  Widget build(BuildContext context) {
    final me = session.me!;
    final theme = Theme.of(context);
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Row(
              children: [
                CircleAvatar(
                  radius: 26,
                  backgroundColor: LumeColors.orangeSoft,
                  child: Text(
                    me.name.isEmpty ? '?' : me.name.characters.first.toUpperCase(),
                    style: const TextStyle(color: LumeColors.orange, fontWeight: FontWeight.w800, fontSize: 20),
                  ),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(me.name, key: const Key('profile-name'), style: theme.textTheme.titleMedium),
                      if (me.email != null) Text(me.email!, style: theme.textTheme.bodySmall),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        Card(
          child: Column(
            children: [
              ListTile(
                key: const Key('profile-logout'),
                leading: const Icon(Icons.logout),
                title: const Text('Sair'),
                onTap: () => session.logout(),
              ),
              const Divider(height: 1),
              ListTile(
                key: const Key('profile-delete'),
                leading: Icon(Icons.delete_outline, color: theme.colorScheme.error),
                title: Text('Excluir conta', style: TextStyle(color: theme.colorScheme.error)),
                subtitle: const Text('Apaga sua conta e seus dados pessoais'),
                onTap: () => showDialog<void>(
                  context: context,
                  builder: (_) => _DeleteAccountDialog(session: session),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

/// Exclusão de conta (LGPD; exigência da App Store): explica o que acontece e pede a senha.
class _DeleteAccountDialog extends StatefulWidget {
  const _DeleteAccountDialog({required this.session});
  final Session session;

  @override
  State<_DeleteAccountDialog> createState() => _DeleteAccountDialogState();
}

class _DeleteAccountDialogState extends State<_DeleteAccountDialog> {
  final _password = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _password.dispose();
    super.dispose();
  }

  Future<void> _confirm() async {
    if (_password.text.isEmpty) {
      setState(() => _error = 'Digite sua senha para confirmar');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.session.deleteAccount(_password.text);
      if (!mounted) return;
      final messenger = ScaffoldMessenger.of(context);
      Navigator.of(context).pop();
      messenger.showSnackBar(const SnackBar(content: Text('Sua conta foi excluída.')));
    } on ApiException catch (e) {
      setState(() => _error = e.statusCode == 401 ? 'Senha incorreta' : e.message);
    } catch (_) {
      setState(() => _error = 'Sem conexão com o servidor. Confira sua internet.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return AlertDialog(
      title: const Text('Excluir conta?'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Isto não tem volta. Vamos apagar seus dados pessoais, endereços e favoritos, '
              'e tirar do ar os cadastros de comércio ou serviço que você tiver.',
            ),
            const SizedBox(height: 16),
            TextField(
              key: const Key('delete-password'),
              controller: _password,
              obscureText: true,
              autofillHints: const [AutofillHints.password],
              decoration: InputDecoration(labelText: 'Sua senha', errorText: _error),
              onSubmitted: (_) => _busy ? null : _confirm(),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(onPressed: _busy ? null : () => Navigator.of(context).pop(), child: const Text('Cancelar')),
        TextButton(
          key: const Key('delete-confirm'),
          style: TextButton.styleFrom(foregroundColor: theme.colorScheme.error),
          onPressed: _busy ? null : _confirm,
          child: _busy
              ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
              : const Text('Excluir'),
        ),
      ],
    );
  }
}
