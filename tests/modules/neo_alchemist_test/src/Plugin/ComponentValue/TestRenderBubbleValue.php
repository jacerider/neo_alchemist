<?php

declare(strict_types=1);

namespace Drupal\neo_alchemist_test\Plugin\ComponentValue;

use Drupal\Core\Security\TrustedCallbackInterface;
use Drupal\Core\StringTranslation\TranslatableMarkup;
use Drupal\neo_alchemist\Attribute\ComponentValue;
use Drupal\neo_alchemist\Shape\ComponentShapePluginInterface;
use Drupal\neo_alchemist\Value\ComponentValuePluginBase;

/**
 * A provider that renders while it resolves, as a view column does.
 *
 * What it renders bubbles into whatever render context is active: a cache
 * tag, a max-age and a placeholder. Nothing is added to the shape's own
 * cacheability, so the render context is the only way it reaches the page.
 */
#[ComponentValue(
  id: 'na_render_bubble_value',
  label: new TranslatableMarkup('Test render bubble value'),
  description: new TranslatableMarkup('Renders a placeholder while it resolves.'),
  group: 'providers',
  prop_types: [
    ComponentShapePluginInterface::STRING,
  ],
  weight: 10,
)]
final class TestRenderBubbleValue extends ComponentValuePluginBase implements TrustedCallbackInterface {

  /**
   * The cache tag the render bubbles.
   */
  public const CACHE_TAG = 'na_render_bubble';

  /**
   * The max-age the render bubbles.
   */
  public const MAX_AGE = 300;

  /**
   * The lazy builder the placeholder stands for.
   */
  public const LAZY_BUILDER = self::class . '::lazyNote';

  /**
   * {@inheritdoc}
   */
  public function provideDefaultValue(mixed $value): mixed {
    // A placeholder keeps its own cacheability, so the tag and max-age sit
    // on the element around it, which is rendered in place.
    $build = [
      '#cache' => [
        'tags' => [self::CACHE_TAG],
        'max-age' => self::MAX_AGE,
      ],
      'lazy' => [
        '#lazy_builder' => [self::LAZY_BUILDER, []],
        '#create_placeholder' => TRUE,
      ],
    ];
    \Drupal::service('renderer')->render($build);
    return 'BUBBLED NOTE';
  }

  /**
   * Lazy builder: the placeholder's content.
   */
  public static function lazyNote(): array {
    return ['#markup' => 'LAZY NOTE'];
  }

  /**
   * {@inheritdoc}
   */
  public static function trustedCallbacks(): array {
    return ['lazyNote'];
  }

  /**
   * {@inheritdoc}
   */
  public static function isApplicable(ComponentShapePluginInterface $shape) {
    return TRUE;
  }

}
