<?php

namespace Drupal\neo_alchemist\Ajax;

use Drupal\Component\Render\MarkupInterface;
use Drupal\Component\Utility\Html;
use Drupal\Core\Ajax\CommandInterface;

/**
 * Defines an AJAX command that shows a toast in the editor.
 *
 * The editor's own message area, over the canvas, which fades by itself: core's
 * MessageCommand writes into the page's messages, which sit across the header
 * and stay until dismissed.
 *
 * @see Drupal.neoAlchemist.toast() in component-parent.ts
 *
 * @ingroup ajax
 */
class InstanceComponentManageToastCommand implements CommandInterface {

  /**
   * Constructs the command.
   *
   * @param \Drupal\Component\Render\MarkupInterface|string $message
   *   The message: markup, such as t() gives, or plain text.
   * @param string $type
   *   The kind of toast: 'status' or 'error'.
   */
  public function __construct(
    protected $message,
    protected string $type = 'status',
  ) {}

  /**
   * {@inheritdoc}
   */
  public function render() {
    // The toast takes HTML and shows only its text. Markup is HTML already;
    // shown as text it read "Undid Image &amp; Text". Plain text is escaped,
    // so an "&" in it is not taken for the start of an entity.
    $message = $this->message instanceof MarkupInterface
      ? (string) $this->message
      : Html::escape((string) $this->message);
    return [
      'command' => 'neoAlchemistToast',
      'message' => $message,
      'type' => $this->type,
    ];
  }

}
