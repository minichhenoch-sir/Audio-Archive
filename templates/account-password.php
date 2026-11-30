<?php
/**
 * Passwort festlegen ueber den Link aus der Einladungs- bzw.
 * Ruecksetz-Mail (ab 1.7.0, AccountController). Im Gast-Rahmen von
 * Nextcloud, bewusst ohne Skripte: ein schlichtes Formular.
 *
 * @var array $_ Parameter aus dem Controller
 */
$escape = static fn ($value): string => htmlspecialchars((string)$value, ENT_QUOTES, 'UTF-8');
?>
<div class="guest-box aa-account-box" style="max-width: 420px; margin: 0 auto; text-align: left;">
<?php if ($_['valid']): ?>
  <h2 style="margin-bottom: 8px;">Passwort festlegen</h2>
  <p style="margin-bottom: 16px;">
    Hallo <?php echo $escape($_['name']); ?>, hier legst du dein Passwort für
    „<?php echo $escape($_['title']); ?>“ fest. Danach meldest du dich mit deinem Namen
    oder deiner E-Mail-Adresse und diesem Passwort an.
  </p>
  <?php if ($_['error'] !== ''): ?>
    <p class="warning" role="alert" style="margin-bottom: 12px;"><?php echo $escape($_['error']); ?></p>
  <?php endif; ?>
  <form method="post" action="<?php echo $escape($_['action']); ?>">
    <input type="hidden" name="k" value="<?php echo $escape($_['k']); ?>">
    <input type="hidden" name="t" value="<?php echo $escape($_['t']); ?>">
    <p style="margin-bottom: 8px;">
      <label for="aa-pw1">Neues Passwort (mindestens <?php echo $escape($_['minLength']); ?> Zeichen)</label><br>
      <input id="aa-pw1" type="password" name="password" autocomplete="new-password" required
             minlength="<?php echo $escape($_['minLength']); ?>" style="width: 100%;">
    </p>
    <p style="margin-bottom: 16px;">
      <label for="aa-pw2">Passwort wiederholen</label><br>
      <input id="aa-pw2" type="password" name="password2" autocomplete="new-password" required
             minlength="<?php echo $escape($_['minLength']); ?>" style="width: 100%;">
    </p>
    <button type="submit" class="primary" style="width: 100%;">Speichern und anmelden</button>
  </form>
<?php else: ?>
  <h2 style="margin-bottom: 8px;">Link nicht mehr gültig</h2>
  <p><?php echo $escape($_['error']); ?></p>
<?php endif; ?>
</div>
