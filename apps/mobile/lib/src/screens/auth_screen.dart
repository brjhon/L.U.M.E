import 'package:material_ui/material_ui.dart';

import '../api_client.dart';
import '../auth/session.dart';
import '../theme.dart';

/// Entrar ou criar conta. Fecha sozinha quando a sessão abre.
class AuthScreen extends StatefulWidget {
  const AuthScreen({super.key, required this.session, this.startWithRegister = false});

  final Session session;
  final bool startWithRegister;

  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _password = TextEditingController();
  late bool _register = widget.startWithRegister;
  bool _busy = false;
  bool _showPassword = false;
  String? _error;

  /// Igual à regra da API (NIST: comprimento em vez de regras de composição).
  static const _minPassword = 10;

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final email = _email.text.trim().toLowerCase();
      if (_register) {
        await widget.session.register(name: _name.text.trim(), email: email, password: _password.text);
      } else {
        await widget.session.login(email, _password.text);
      }
      if (mounted) Navigator.of(context).pop(true);
    } on ApiException catch (e) {
      setState(() => _error = e.statusCode == 429 ? 'Muitas tentativas. Aguarde um minuto e tente de novo.' : e.message);
    } catch (_) {
      setState(() => _error = 'Sem conexão com o servidor. Confira sua internet.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(_register ? 'Criar conta' : 'Entrar')),
      body: SafeArea(
        child: Form(
          key: _form,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 24, 20, 24),
            children: [
              Text(_register ? 'Crie sua conta' : 'Bem-vindo de volta', style: theme.textTheme.headlineSmall),
              const SizedBox(height: 6),
              Text(
                _register
                    ? 'Para salvar favoritos e participar da comunidade do seu condomínio.'
                    : 'Entre com o e-mail e a senha da sua conta.',
                style: theme.textTheme.bodyMedium?.copyWith(color: LumeColors.textMuted),
              ),
              const SizedBox(height: 24),
              if (_register) ...[
                TextFormField(
                  key: const Key('auth-name'),
                  controller: _name,
                  textCapitalization: TextCapitalization.words,
                  autofillHints: const [AutofillHints.name],
                  decoration: const InputDecoration(labelText: 'Nome', prefixIcon: Icon(Icons.person_outline)),
                  validator: (v) => (v ?? '').trim().length < 2 ? 'Informe seu nome' : null,
                ),
                const SizedBox(height: 12),
              ],
              TextFormField(
                key: const Key('auth-email'),
                controller: _email,
                keyboardType: TextInputType.emailAddress,
                autocorrect: false,
                autofillHints: const [AutofillHints.email],
                decoration: const InputDecoration(labelText: 'E-mail', prefixIcon: Icon(Icons.mail_outline)),
                validator: (v) =>
                    RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch((v ?? '').trim()) ? null : 'E-mail inválido',
              ),
              const SizedBox(height: 12),
              TextFormField(
                key: const Key('auth-password'),
                controller: _password,
                obscureText: !_showPassword,
                autofillHints: [_register ? AutofillHints.newPassword : AutofillHints.password],
                decoration: InputDecoration(
                  labelText: 'Senha',
                  helperText: _register ? 'Pelo menos $_minPassword caracteres. Uma frase é ótima.' : null,
                  prefixIcon: const Icon(Icons.lock_outline),
                  suffixIcon: IconButton(
                    tooltip: _showPassword ? 'Esconder senha' : 'Mostrar senha',
                    icon: Icon(_showPassword ? Icons.visibility_off_outlined : Icons.visibility_outlined),
                    onPressed: () => setState(() => _showPassword = !_showPassword),
                  ),
                ),
                validator: (v) {
                  if ((v ?? '').isEmpty) return 'Informe a senha';
                  if (_register && v!.length < _minPassword) return 'Mínimo de $_minPassword caracteres';
                  return null;
                },
                onFieldSubmitted: (_) => _submit(),
              ),
              if (_error != null) ...[
                const SizedBox(height: 16),
                Container(
                  key: const Key('auth-error'),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: theme.colorScheme.errorContainer,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Text(_error!, style: TextStyle(color: theme.colorScheme.onErrorContainer)),
                ),
              ],
              const SizedBox(height: 24),
              FilledButton(
                key: const Key('auth-submit'),
                onPressed: _busy ? null : _submit,
                child: _busy
                    ? const SizedBox(
                        width: 22,
                        height: 22,
                        child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white),
                      )
                    : Text(_register ? 'Criar conta' : 'Entrar'),
              ),
              const SizedBox(height: 12),
              TextButton(
                key: const Key('auth-toggle'),
                onPressed: _busy
                    ? null
                    : () => setState(() {
                          _register = !_register;
                          _error = null;
                        }),
                child: Text(_register ? 'Já tenho conta: entrar' : 'Não tem conta? Criar agora'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
